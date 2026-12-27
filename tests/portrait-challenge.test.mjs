import test from "node:test";
import assert from "node:assert/strict";
import {
  makeChallenge,
  gradeChallenge,
  challengePage,
} from "../studio/portrait/challenge.mjs";

const image = (value) =>
  "data:image/jpeg;base64," + Buffer.from(value).toString("base64");
const images = Object.fromEntries(
  ["A05", "A06", "apron", "royal", "brocade", "child"].map((id) => [
    id,
    image(id),
  ]),
);
const { key, bundle } = makeChallenge(images);
// This oracle is synthetic. It must never be merged into real evaluations.
function oracle() {
  return {
    version: bundle.version,
    answers: key.answers.map(({ id, decision }) => ({ id, decision })),
  };
}
test("独立验题包只含题面和原图，稳定版本不依赖随机顺序", () => {
  assert.equal(bundle.cases.length, 22);
  assert.equal(Object.keys(bundle.images).length, 6);
  assert.equal(new Set(bundle.cases.map((item) => item.id)).size, 22);
  const html = challengePage(bundle);
  for (const item of key.answers) {
    assert(!JSON.stringify(bundle).includes(item.reason));
    assert(!html.includes(item.reason));
  }
  for (const item of bundle.cases) {
    assert.deepEqual(Object.keys(item).sort(), [
      "focus",
      "id",
      "image",
      "prompt",
      "sample",
      "title",
    ]);
    assert(bundle.images[item.image]);
    const [x, y, w, h] = item.focus,
      [u, v] = item.sample;
    assert(
      x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1000 && y + h <= 1000,
    );
    assert(x <= u && u < x + w && y <= v && v < y + h);
  }
  assert.deepEqual(makeChallenge(images).key, key);
  const edited = makeChallenge({ ...images, apron: image("edited") });
  assert.notEqual(edited.bundle.version, bundle.version);
  assert.throws(() =>
    makeChallenge({ ...images, A05: "https://example.com/image.jpg" }),
  );
  assert.throws(() => makeChallenge({ ...images, A05: undefined }));
});
test("正反样例分开统计，严重错误须拒绝，正常样例的误杀上限为一条", () => {
  const answers = oracle();
  answers.answers.reverse();
  const result = gradeChallenge(key, answers);
  assert.equal(result.status, "pass");
  assert.deepEqual(result.serious, { hits: 10, total: 10, rate: 1 });
  assert.deepEqual(result.normal, { falseRejects: 0, total: 10, rate: 0 });
  assert.deepEqual(result.review, { hits: 2, total: 2 });
  const controls = answers.answers.filter(
    (answer) => answer.decision === "pass",
  );
  controls[0].decision = "review";
  assert(gradeChallenge(key, answers).passed);
  controls[1].decision = "reject";
  assert(!gradeChallenge(key, answers).passed);
  const caught = oracle();
  const critical = key.answers.find((item) => item.critical);
  caught.answers.find((item) => item.id === critical.id).decision = "review";
  const failed = gradeChallenge(key, caught);
  assert.equal(failed.status, "fail");
  assert.equal(failed.serious.rate, 0.9);
  assert.deepEqual(failed.criticalMisses, [critical.id]);
  const missedReview = oracle();
  missedReview.answers.find((row) => row.decision === "review").decision =
    "pass";
  assert(!gradeChallenge(key, missedReview).passed);
});
test("未测没有分数，缺失、重复、未知编号、非法决定及错版本不能过关", () => {
  const pending = gradeChallenge(key);
  assert.equal(pending.status, "pending");
  assert.equal(pending.serious.rate, null);
  assert.equal(pending.normal.rate, null);
  const { version, answers } = oracle();
  for (const reply of [
    {},
    { version: "wrong", answers },
    { version, answers: answers.slice(1) },
    { version, answers: [...answers, answers[0]] },
    { version, answers: [...answers, { id: "unknown", decision: "pass" }] },
    {
      version,
      answers: [
        ...answers.slice(1),
        { id: answers[0].id, decision: "unknown" },
      ],
    },
    { version, answers: [...answers, null] },
  ]) {
    const invalid = gradeChallenge(key, reply);
    assert.equal(invalid.status, "fail");
    assert.equal(invalid.serious.rate, null);
    assert(invalid.issues.length > 0);
  }
});
