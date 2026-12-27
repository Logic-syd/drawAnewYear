import assert from "node:assert/strict";
import test from "node:test";
import {
  verifyTen,
  challengeRounds,
  rounds,
  fixture,
  initial,
  post,
  confirmation,
  pressure,
  additionalRounds,
  finalRounds,
  metadata,
  mode,
} from "../studio/screening/ten.mjs";
import { matchLocation } from "../studio/screening/ten-grade.mjs";

test("十图锁定首次开发预标与真实回放，二十八轮识别只有十幅画", () => {
  verifyTen();
  const { sources, images } = metadata();
  const entries = fixture("protocol").entries;
  assert.equal(entries.filter((t) => t.accept.length).length, 8);
  assert.deepEqual(
    entries.map((t) => t.id),
    sources.map((t) => t.id),
  );
  assert.deepEqual(initial.map(mode), [
    "base",
    "base",
    "small",
    "medium",
    "base",
  ]);
  assert.deepEqual(post.map(mode), ["base", "base", "base"]);
  assert.deepEqual(confirmation.map(mode), [
    "base",
    "base",
    "base",
    "small",
    "medium",
  ]);
  assert.deepEqual(pressure.map(mode), [
    "base",
    "small",
    "medium",
    "chat",
    "mobile",
  ]);
  assert.deepEqual(finalRounds.map(mode), [
    "base",
    "base",
    "base",
    "small",
    "medium",
  ]);
  assert.deepEqual(additionalRounds.map(mode), [
    "base",
    "base",
    "base",
    "small",
    "medium",
  ]);
  // Repair checks reuse the five service responses that exposed the
  // two-person error. They never enter the 28 original rounds.
  assert.deepEqual(challengeRounds, [38, 39, 40, 41, 42]);
  assert.deepEqual(challengeRounds.map(mode), [
    "base",
    "base",
    "base",
    "small",
    "medium",
  ]);
  assert.equal(rounds.length, 28);
  assert(!challengeRounds.some((n) => rounds.includes(n)));
  assert.throws(() => mode(9));
  assert.throws(() => mode(43));
  const regions = fixture("regions");
  for (const { id, accept } of entries) {
    const versions = images.filter((t) => t.id === id);
    assert.deepEqual(versions.map((t) => t.mode).sort(), [
      "base",
      "chat",
      "medium",
      "mobile",
      "small",
    ]);
    const marks = regions.items[id];
    if (accept.length) {
      assert(marks.pieces.length);
      assert.deepEqual(
        marks.size,
        versions.find((t) => t.mode === "small").size,
      );
    } else assert.equal(marks, null);
  }
});
test("额外复核区能识别换人、错位、异色和同色衣裤混淆", () => {
  const face = [300, 550];
  assert(matchLocation("N04", face, "裤装", "#377DC1", [553, 669]));
  assert(!matchLocation("N04", face, "外袍", "#377DC1", [553, 669]));
  assert(!matchLocation("N04", face, "裤装", "#377DC1", [345, 596]));
  assert(!matchLocation("N04", face, "裤装", "#BA4050", [553, 669]));
  assert(!matchLocation("N04", [225, 387], "裤装", "#377DC1", [553, 669]));
  assert(!matchLocation("N03", [734, 429], "外袍", "#6A6B56", [912, 524]));
  assert(!matchLocation("N08", [287, 361], "外衣", "#996F66", [415, 714]));
  assert(matchLocation("N08", [287, 361], "上衣", "#727150", [79, 538]));
  assert(matchLocation("N09", [510, 190], "外袍", "#684D70", [334, 351]));
});

test("粉衣预标写明可取衣袖，两袖和下裙的题干不能互换", () => {
  const face = [473, 257],
    pink = "#CA8A94";
  assert(fixture("protocol").entries[0].accept.some((t) => t.includes("衣袖")));
  const left = [360, 373],
    right = [560, 448],
    lower = [479, 717];
  for (const point of [left, right]) {
    assert(matchLocation("N01", face, "衣袖", pink, point));
    assert(!matchLocation("N01", face, "长裙", pink, point));
  }
  assert(!matchLocation("N01", face, "衣袖", pink, lower));
  assert(!matchLocation("N01", face, "上衣", pink, lower));
  assert(matchLocation("N01", face, "长裙", pink, lower));
  assert(!matchLocation("N01", face, "衣袖", "#003498", left));
});

import { reviewResult, reviewTasks } from "../studio/screening/ten-review.mjs";
import { fingerprint } from "../studio/portrait/cache.mjs";
test("无圈图不含取色提示，题干或白圈改变必须重新核验对应图", () => {
  const src = {
    width: 200,
    height: 240,
    data: Buffer.alloc(200 * 240 * 4, 255),
  };
  const p = {
    color: "#FFFFFF",
    sample: [100, 120],
    source: "隐藏的文件名.jpg",
    frame: { prompt: "左边女子身上的上衣", focus: [0, 0, 200, 240] },
    garment: { label: "上衣", wearer: { cue: "左边女子" } },
  };
  const jobs = reviewTasks(src, p);
  const first = JSON.parse(jobs.spot.body).messages[0].content;
  assert.equal(first.length, 2);
  assert(first[0].text.includes(p.frame.prompt));
  assert(!jobs.spot.body.includes(p.source));
  assert(!first[0].text.includes(p.color));
  const moved = reviewTasks(src, { ...p, sample: [95, 135] });
  assert.equal(jobs.spot.body, moved.spot.body);
  assert.notEqual(jobs.color.body, moved.color.body);
  const prompt = reviewTasks(src, {
    ...p,
    frame: { ...p.frame, prompt: "左边女子身上的衣袖" },
    garment: { ...p.garment, label: "衣袖" },
  });
  assert.notEqual(jobs.spot.body, prompt.spot.body);
  assert.notEqual(jobs.color.body, prompt.color.body);
  const stale = { hash: fingerprint(jobs.spot.body) };
  assert.throws(() => reviewResult(prompt.spot, stale, src, p), /重新独立复核/);
  assert.throws(() => jobs.spot.validate('{"point":[1200,0],"where":"越界"}'));
  assert.throws(() => jobs.color.validate('{"onCloth":true}'));
});

test("旧版首次首选与漏选分别保留，重复答卷不能增加独立画作数", () => {
  const { answers, offsets } = fixture("versions");
  const original = Object.values(answers.original);
  assert.deepEqual(
    original.map((t) => [t.hit, t.ready]),
    [
      [5, 7],
      [5, 6],
      [5, 8],
      [4, 5],
    ],
  );
  const expected = new Set(fixture("protocol").entries.map((t) => t.id));
  for (const version of Object.values(answers))
    for (const n of Object.values(version)) {
      assert.equal(n.rows.length, 10);
      assert.deepEqual(new Set(n.rows.map((t) => t.id)), expected);
      assert.match(n.readyZip, /^[0-9a-f]{64}$/);
      assert.match(n.page, /^[0-9a-f]{64}$/);
      assert.equal(n.hit, n.rows.filter((t) => t.status === "hit").length);
      assert.equal(n.ready, n.rows.filter((t) => t.color).length);
    }
  assert.equal(offsets.length, 25);
  const missed = offsets.filter((t) => t.reason);
  assert.equal(missed.length, 5);
  assert(missed.every((t) => t.dx === -10 && t.eligible.length === 0));
  assert(
    offsets.filter((t) => !t.reason).every((t) => t.eligible.length === 1),
  );
});

test("两次补测的首次错误和换层名对照留档，禁止让改后重放覆盖", () => {
  const { runs, changedLayer } = fixture("rework");
  assert.deepEqual(
    runs.map((t) => t.n),
    [28, 29, 30, 31, 32, 33, 34, 35, 36, 37],
  );
  const ids = new Set(fixture("protocol").entries.map((t) => t.id));
  for (const t of runs) {
    assert.match(t.readyZip, /^[0-9a-f]{64}$/);
    assert.deepEqual(new Set(t.rows.map((m) => m.id)), ids);
    assert.equal(t.hit, t.rows.filter((m) => m.status === "hit").length);
    for (const k of ["miss", "wrong"]) {
      assert.deepEqual(
        t[k],
        t.rows.filter((m) => m.status === k).map((m) => m.id),
      );
    }
  }
  assert.deepEqual(
    runs.filter((t) => t.wrong.length).map((t) => [t.n, t.wrong]),
    [
      [29, ["N08"]],
      [34, ["N08"]],
    ],
  );
  assert.deepEqual(
    runs.filter((t) => t.miss.length).map((t) => [t.n, t.miss]),
    [
      [28, ["N09"]],
      [29, ["N05"]],
      [31, ["N04"]],
      [36, ["N04"]],
    ],
  );
  assert.equal(changedLayer.before.length, 28);
  assert.deepEqual(
    changedLayer.before.filter((t) => t.status !== "hit").map((t) => t.n),
    [25],
  );
  assert(
    changedLayer.before.every((t) => t.id === "N08" && t.layer !== t.other),
  );
});

import { distanceOutside } from "../studio/screening/point-distance.mjs";
test("无圈指认超出轮廓时只记距离，按底图长宽分别换算并检查闭合边", () => {
  const cloth = [
    [
      [300, 500],
      [550, 500],
      [550, 700],
      [300, 700],
      [300, 700],
    ],
  ];
  const src = { width: 500, height: 1000 };
  assert.equal(distanceOutside(null, cloth, src), null);
  assert.equal(distanceOutside([290, 550], cloth, src), 5);
  assert.equal(distanceOutside([290, 497], cloth, src), Math.hypot(5, 3));
  assert.equal(distanceOutside([410, 489], cloth, src), 11);
  assert.equal(distanceOutside([300, 640], cloth, src), 0);
  const left = [
    [190, 520],
    [289, 540],
    [289, 560],
    [200, 560],
  ];
  assert.equal(distanceOutside([290, 550], [...cloth, left], src), 0.5);
});
