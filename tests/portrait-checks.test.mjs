import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import {
  dataDir,
  read,
  model,
  collect,
  cost,
  lookup,
} from "../studio/portrait/cache.mjs";
import {
  checkInventory,
  checkPick,
  overlap,
  compare,
  summaryOf,
  metricsFor,
  evaluate,
  makeTrials,
} from "../studio/portrait/checks.mjs";
import { replay } from "../studio/strokeCheck.mjs";
import { pigments } from "../src/core.ts";
const ref = read(new URL("reference.json", dataDir));
const records = read(new URL("sources.json", dataDir));
const square = [
  [
    [0, 0],
    [1000, 0],
    [1000, 1000],
    [0, 1000],
  ],
];
const src = {
  width: 3,
  height: 3,
  data: Uint8Array.from(Array(9).fill([168, 120, 69, 255]).flat()),
};
const gold = read(
  new URL("../../studio/mama-qing-picks.json", dataDir),
).paintings.find((p) => p.title === "雍正皇后像").topics[0];
const replayed = replay(
  gold,
  gold.steps.map((i) => [i, false]),
);
const pick = {
  color: gold.color,
  focus: [0, 0, 3, 3],
  sample: [1, 1],
  recipe: gold.steps.map((i) => pigments[i]),
  mixed: replayed.color,
  score: replayed.rating,
  passed: true,
  garment: {
    index: 0,
    label: "外袍",
    tone: "黄",
    pixels: 1000,
    polygons: square,
  },
};
const proof = { color: pick.color, passed: true, earlyBest: 98.9 };
test("三十幅唯一来源，六类均衡，参照不从模型生成", () => {
  checkInventory(records, ref);
  assert.equal(Object.values(ref.cases).flatMap((r) => r.targets).length, 26);
  assert.deepEqual(
    ref.cases.L04.targets.map((p) => p.piece),
    ["豆绿围裙", "玫红长裙"],
  );
  assert.equal(ref.cases.L12.targets[0].piece, "金黄外袍");
  assert.equal(ref.cases.L14.targets[0].piece, "藏蓝绣袍");
  assert.ok(ref.cases.A05.cue);
  assert.throws(() => checkInventory([...records.slice(1), records[1]], ref));
  assert.throws(() => checkInventory(records.slice(1), ref));
});
test("核验原图像素、题面、轮廓、配方、捷径与实际回放，破坏任一项均失败", () => {
  assert.equal(pick.color, "#A87845");
  assert.deepEqual(checkPick(src, pick, proof), []);
  for (const mutation of [
    { sample: [9, 9] },
    { sample: [1.2, 0] },
    { color: "#A87846" },
    { focus: [0, 0, 1, 1] },
    { focus: [0, 0, 4, 3] },
    { garment: { polygons: [] } },
    { recipe: pick.recipe.slice(0, 6) },
    { recipe: Array(21).fill("石青") },
    { recipe: ["坏", ...pick.recipe] },
    { mixed: "#FFFFFF" },
    { score: 100 },
  ]) {
    assert.ok(checkPick(src, { ...pick, ...mutation }, proof).length);
  }
  assert.ok(checkPick(src, pick, { ...proof, earlyBest: 99 }).length);
  assert.ok(checkPick(src, pick, null).length);
});
test("同名衣物不能跨人命中，不给缺失识别计暂缓成功", () => {
  const side = [
      [
        [0, 0],
        [400, 0],
        [400, 1000],
        [0, 1000],
      ],
    ],
    other = [
      [
        [600, 0],
        [1000, 0],
        [1000, 1000],
        [600, 1000],
      ],
    ];
  assert.equal(overlap(side, other), 0);
  assert.equal(overlap(side, side), 1);
  const source = { id: "X", src, title: "练习", size: [3, 3] };
  const region = { polygons: square, label: "外袍", tone: "黄" };
  const pred = { regions: [region], items: [pick], primary: 0 };
  const check = (r, p = pred) =>
    evaluate(source, r, p, new Map([[pick.color, proof]]));
  const automatic = check({ targets: [] });
  assert.equal(automatic.status, "review");
  assert.equal(
    check({ targets: [] }, { regions: [], items: [] }).status,
    "held",
  );
  assert.equal(
    check({ targets: [] }, { regions: [], items: [], error: "缺少响应" })
      .status,
    "missing",
  );
  const target = {
    piece: "金黄外袍",
    labels: ["外袍"],
    tones: ["黄"],
    polygons: square,
  };
  const row = check({ targets: [target] });
  assert.equal(row.status, "ok");
  assert.equal(check({ targets: [target], cue: [200, 200] }).status, "review");
  assert.equal(
    check({ targets: [{ ...target, polygons: side }] }).checks[0].ready,
    false,
  );
  assert.equal(
    check({ targets: [{ ...target, tones: ["红"] }] }).checks[0].classified,
    true,
  );
  assert.equal(metricsFor([row, automatic]).primary.total, 1);
  assert.equal(metricsFor([]).hard.passed, null);
  assert.deepEqual(makeTrials([source], [automatic]), []);
  const snapshot = {
    version: "a",
    challengeVersion: "b",
    rows: [row],
    metrics: metricsFor([row]),
    judge: { cases: [] },
  };
  const old = summaryOf(snapshot);
  assert.deepEqual(compare(old, snapshot).changes, []);
  assert.throws(() => compare({ ...old, version: "wrong" }, snapshot));
  assert.ok(
    compare(old, {
      ...snapshot,
      rows: [{ ...row, status: "review" }],
    }).regressions.includes("X"),
  );
});
test("默认离线，改提示词不沿用旧回包，二次采集不发请求", async () => {
  const path = pathToFileURL(
    join(mkdtempSync(join(tmpdir(), "portrait-")), "fixture.json"),
  );
  const item = { id: "x", body: JSON.stringify({ model, input: 1 }) };
  let calls = 0;
  const send = async () => {
    calls++;
    return Response.json({
      model,
      usage: { prompt_tokens: 100, completion_tokens: 10 },
      choices: [{ finish_reason: "stop", message: { content: "{}" } }],
    });
  };
  const go = (limit) =>
    collect([item], path, () => {}, { send, key: "test", limit });
  assert.equal((await go(0)).calls, 0);
  assert.equal((await go(1)).calls, 1);
  assert.equal((await go(1)).calls, 0);
  assert.equal(lookup(read(path), JSON.stringify({ model, input: 2 })), null);
  assert.equal(calls, 1);
  assert.equal(cost({ prompt_tokens: 100, completion_tokens: 10 }), 0.0003);
  assert.equal(cost(null), null);
  await assert.rejects(
    collect([{ id: "a", body: '{"model":"other"}' }], path, () => {}, {
      send,
      key: "test",
      limit: 1,
    }),
  );
});
test("有限笔数证明要覆盖全部开局配比，能发现一笔捷径", async () => {
  const { openingProof } = await import("../studio/portrait/checks.mjs");
  const { mix } = await import("../src/core.ts");
  const { early, results } = openingProof([pick.color, mix([0])]);
  assert.equal(early, 40080);
  assert.equal(results[0].passed, true);
  assert.equal(results[1].passed, false);
});
test("一次截断单独补测，原请求不可覆盖。截断结果不能当成空画", async () => {
  const { recoveryJob, fingerprint } =
    await import("../studio/portrait/cache.mjs");
  const source = {
    id: "X",
    body: JSON.stringify({ model, max_completion_tokens: 2200 }),
  };
  assert.equal(recoveryJob(source, {}), null);
  const cache = { [fingerprint(source.body)]: { model, error: "输出不完整" } };
  const job = recoveryJob(source, cache);
  assert.equal(JSON.parse(job.body).max_completion_tokens, 4000);
  assert.equal(lookup(cache, job.body), null);
  assert.equal(lookup(cache, source.body).error, "输出不完整");
});
test("冻结的独立验题与每个请求对应，问卷或渲染逻辑变化需要重新采集", async () => {
  const { lookupJudgments, cachePath } =
    await import("../studio/portrait/cache.mjs");
  const base = read(new URL("baseline.json", dataDir));
  const stub = { version: base.challengeVersion, cases: base.judge };
  const cache = read(cachePath("judge"));
  const rows = lookupJudgments(stub, cache);
  assert.equal(rows.length, 22);
  for (const { id, row } of rows) assert.equal(JSON.parse(row.content).id, id);
  assert.deepEqual(
    lookupJudgments({ ...stub, version: "different" }, cache),
    [],
  );
});
