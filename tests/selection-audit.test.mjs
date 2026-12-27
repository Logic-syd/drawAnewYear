import assert from "node:assert/strict";
import { test } from "node:test";
import { fingerprint } from "../studio/portrait/cache.mjs";
import { allowance, charge } from "../studio/selection/budget.mjs";
import { attach, receipts } from "../studio/selection/receipt.mjs";
import {
  compareSheet,
  parseChoice,
  pairStats,
} from "../studio/selection/comparison.mjs";
import { frozen } from "../studio/selection/capture.mjs";

test("1.0 · 全画互换独立评判，同一边连胜不算同一版连胜", () => {
  frozen("comparison");
  const response = (id, firstNew, choice) => ({
    id,
    firstNew,
    swapped: id === 0,
    identical: id === 2,
    answer: choice ? { choice, reason: "衣料" } : undefined,
  });
  const a = ["甲", "甲", "相当", "乙", "都不合适", "相当"].map((choice, id) =>
    response(id, true, choice),
  );
  const b = ["乙", "甲", "相当", "甲", "都不合适", null].map((choice, id) =>
    response(id, false, choice),
  );
  const s = pairStats([a, b]);
  assert.deepEqual(s.all, {
    total: 6,
    current: 1,
    prior: 1,
    tie: 1,
    neither: 1,
    split: 1,
    error: 1,
  });
  assert.equal(s.same.tie, 1);
  assert.equal(s.switched.current, 1);
  assert.throws(() => pairStats([a, a]));
  assert.throws(() => pairStats([a, b.slice(1)]));
  for (const raw of [
    "null",
    '{"choice":"新","reason":"好"}',
    '{"choice":"甲","reason":" "}',
  ])
    assert.throws(() => parseChoice(raw));
  assert.equal(parseChoice('{"choice":"相当","reason":"同色"}').choice, "相当");
});
test("1.0 · 比较只读有依据的真实色值，两边互换不动原画", () => {
  const data = Buffer.alloc(10 * 30 * 4, 255);
  for (let i = 0; i < 150 * 4; i += 4) data[i] = 0;
  const src = { width: 10, height: 30, data },
    original = fingerprint(data);
  const a = { sample: [3, 8], color: "#00FFFF" },
    b = { sample: [4, 23], color: "#FFFFFF" };
  assert(!compareSheet(src, a, b).equals(compareSheet(src, b, a)));
  assert(compareSheet(src, a, a).equals(compareSheet(src, a, a)));
  assert.equal(fingerprint(data), original);
  assert.throws(() => compareSheet(src, { ...a, sample: [3, 19] }, b));
  assert.throws(() => compareSheet(src, { ...a, sample: [-1, 8] }, b));
  assert.throws(() => compareSheet(src, a, { ...b, sample: [10, 22] }));
});
test("1.0 · 账本拒收漏记、篡改答复或用量、重复成功、重复核对及未决请求", () => {
  const model = "gpt-6.1-sol";
  const jobs = ["x", "y"].map((id) => ({
    id,
    batch: "unit",
    body: JSON.stringify({
      model,
      max_completion_tokens: 800,
      messages: [{ content: [{ type: "text", text: id }] }],
    }),
    validate: JSON.parse,
  }));
  const content = '{"valid":true}';
  const usage = { prompt_tokens: 800, completion_tokens: 320 };
  const rows = jobs.map(({ id, batch, body }, i) => ({
    id,
    batch,
    hash: fingerprint(body),
    replyHash: fingerprint(content),
    reserve: allowance(body),
    usage,
    n: i + 1,
    status: "ok",
  }));
  const cache = Object.fromEntries(
    rows.map((r) => [r.hash, { model, content, usage }]),
  );
  const audit = (rows) => receipts(rows, () => cache);
  const r = audit(rows);
  assert.equal(r.verify(jobs).length, 2);
  assert.equal(r.finish().ok, 2);
  assert.throws(() => r.verify([jobs[0]]));
  assert.throws(() => audit(rows).finish());
  const first = rows[0];
  assert.throws(() => audit([...rows, { ...first, n: 3 }]));
  for (const key of [
    { n: 2 },
    { batch: "../test" },
    { status: "pending" },
    { status: "ok", usage: undefined },
    { reserve: 0 },
    { usage: { ...first.usage, prompt_tokens: 1e6 } },
  ]) {
    assert.throws(() => audit([{ ...first, ...key }]));
  }
  for (const key of [
    { id: "unrelated" },
    { replyHash: "invalid" },
    { hash: "invalid" },
    { reserve: first.reserve + 0.001 },
    { usage: { ...first.usage, completion_tokens: 10 } },
  ]) {
    const log = audit([{ ...first, ...key }]);
    assert.throws(() => log.verify([jobs[0]]));
  }
  assert.equal(allowance(jobs[0].body), first.reserve);
  assert(charge(first.usage) > 0);
});
test("1.0 · 盲审中首选为空、无效答复都要计入分母", () => {
  const rows = [{ id: "a" }, { id: "b", primary: 0 }, { id: "c", primary: 1 }];
  const verdict = {
    id: "c",
    hash: "v",
    answer: { onCloth: true, baseColor: true, pass: true },
  };
  const error = { id: "b", error: "未完成" };
  const result = attach(rows, [error, verdict]);
  assert.deepEqual([result.total, result.accepted, result.answered], [3, 1, 1]);
  assert.equal(result.list[0].missing, true);
  assert.equal(result.list[1].error, "未完成");
  assert.throws(() => attach(rows, [error, verdict, verdict]));
  assert.throws(() =>
    attach(rows, [error, verdict, { ...verdict, id: "not-in-deck" }]),
  );
  assert.throws(() => attach(rows, [error, verdict, { ...verdict, id: "a" }]));
});
