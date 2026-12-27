import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { prepareFrames } from "../studio/autoFrame.ts";
import { curate, priority, lead, arrange } from "../studio/curate.ts";
import { dyePlan, dyeAlternates } from "../studio/report.ts";
import { hex } from "../studio/analyze.ts";
import { mix, pigments } from "../src/core.ts";
import {
  allowance,
  charge,
  spent,
  reserve,
} from "../studio/selection/budget.mjs";
import { parseVerdict, sheet, question } from "../studio/selection/review.mjs";
import { frozen } from "../studio/selection/capture.mjs";
import { settings, clothEvidence } from "../studio/selection/evidence.mjs";
import { attach } from "../studio/selection/receipt.mjs";
import { ringMargin, screens } from "../studio/framing/metrics.mjs";
import { replay } from "../studio/strokeCheck.mjs";

const size = [192, 288];
function cloth(color = "#CC9C85", detail) {
  const [width, height] = size;
  const data = new Uint8Array(width * height * 4);
  const rgba = (c) => [...Buffer.from(c.slice(1), "hex"), 255];
  const base = rgba(color);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data.set(detail?.(x, y) ? rgba(detail(x, y)) : base, 4 * (x + y * width));
  return { width, height, data };
}
const wearer = { id: 1, cue: "站着的女子", kind: "女子", face: [490, 210] };
const rect = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const g = {
  owner: 1,
  wearer,
  layer: "主衣",
  label: "外袍",
  tone: "粉",
  anchors: [
    [470, 450],
    [580, 640],
  ],
  polygons: [rect(200, 300, 600, 490)],
};
function use(src, regions = [g], folder = "0001") {
  const scene = { people: [wearer], regions };
  const { frames } = prepareFrames(size, scene, [], folder);
  const before = structuredClone({ scene, frames });
  const result = curate(src, scene, frames, folder);
  assert.deepEqual({ scene, frames }, before);
  for (let i = 0; i < frames.length; i++) {
    assert.deepEqual(result.frames[i].focus, frames[i].focus);
    assert.equal(result.frames[i].prompt, frames[i].prompt);
  }
  return result;
}
function verify(src, p) {
  assert(p && p.cloth);
  const [x, y] = p.sample;
  assert.equal(hex(src.data, 4 * (x + y * src.width)), p.color);
  assert.equal(p.cloth.rank, priority(p));
  assert(p.recipe.length >= 7 && p.recipe.length <= 20);
  assert(p.score >= 99);
  assert.equal(
    replay(
      p,
      p.recipe.map((name) => [pigments.indexOf(name), false]),
    ).rating,
    p.score,
  );
  for (const screen of screens)
    assert(ringMargin(size, p.focus, p.sample, screen) >= 10);
}

test("1.0 · 验收口径、选题算法、题面和补充检查在跑分前封存", () => {
  for (const name of ["frozen", "selector", "judge", "stress", "controls"])
    assert.match(frozen(name), /^[a-f0-9]{64}$/);
  assert.equal(settings.totals.paintings, 45);
  assert.equal(settings.minimums.pairedFirst, 40);
  assert.equal(settings.minimums.legacyFirstLosses, 0);
  assert.equal(settings.budgetUSD, 5);
  const source = readFileSync("studio/curate.ts", "utf8");
  assert.doesNotMatch(
    source,
    /tests\/|reference\.json|[AML]\d\d\b|\.title\b|\.id === "|\.file\.includes\(/,
  );
});
test("1.0 · 有橙调的粉衣、老绢上的橄榄衣和暗马甲还原真实底色，金线不能替换底色", () => {
  for (const [color, tone] of [
    ["#CC9C85", "粉"],
    ["#6F6536", "绿"],
    ["#3A332B", "黑"],
  ]) {
    const src = cloth(color, (x, y) =>
      x % 21 === 0 || y % 23 === 0 ? "#C6A964" : null,
    );
    const p = lead(use(src, [{ ...g, tone }]).swatches);
    verify(src, p);
    assert.equal(p.color, color);
    assert(clothEvidence(src, g.polygons, p).pass);
  }
});
test("1.0 · 色域搜索不改像素，不拿六笔内有解的底色或一个孤立像素出题", () => {
  const early = mix([0]);
  for (const src of [
    cloth(early),
    cloth(early, (x, y) => (x === 81 && y === 132 ? "#CC9C85" : null)),
  ]) {
    const original = src.data.slice();
    assert.equal(use(src).swatches.length, 0);
    assert.deepEqual(src.data, original);
  }
});
test("1.0 · 身份冲突和非目标人物不得因存在可用配方重新入选", () => {
  const src = cloth();
  for (const patch of [
    { disputed: true },
    { kind: "孩童" },
    { kind: "男子" },
    { kind: "未明" },
    { id: 2 },
  ]) {
    const row = use(src, [{ ...g, wearer: { ...wearer, ...patch } }]);
    assert(!row.swatches.length && !row.frames[0].file);
  }
  assert(!use(src, [{ ...g, excluded: "角色判断不一致" }]).swatches.length);
});

test("1.0 · 重命名、调换导入次序、重复图片都不更换同画首选，备选去重", () => {
  const src = cloth("#CC9C85", (x, y) => (y >= 165 ? "#638A5D" : null));
  const clothes = [
    { ...g, polygons: [rect(120, 260, 760, 300)] },
    {
      ...g,
      tone: "绿",
      label: "长裙",
      layer: "下装",
      anchors: [[430, 690]],
      polygons: [rect(180, 580, 640, 270)],
    },
  ];
  const make = (folder, name) => ({
    name,
    folder,
    ...use(src, clothes, folder),
  });
  const a = make("0001", "同名.jpg"),
    b = make("0002", "同名.jpg"),
    c = make("0003", "别名.jpg");
  const target = lead(a.swatches);
  verify(src, target);
  assert.equal(lead(b.swatches).color, target.color);
  assert.equal(lead(c.swatches).color, target.color);
  assert.equal(lead(a.swatches.slice().reverse()).color, target.color);
  for (const rows of [
    [a, b, c],
    [c, a, b],
  ]) {
    const first = dyePlan(rows);
    assert.equal(first.length, 3);
    const alternatives = dyeAlternates(rows, first);
    assert.equal(alternatives.length, 3);
    assert(alternatives.every((p) => p.color !== target.color));
    assert(
      first.every(
        (p) =>
          p.color === target.color && p.frame.file.startsWith(p.folder + "/"),
      ),
    );
    assert.equal(arrange(first.concat(first)).length, 3);
  }
  assert(!lead([{ ...target, frame: { ...target.frame, small: true } }]));
});
test("1.0 · 题目图无文件名、画名、真实色值、配方或排序信息，拒收错误像素", () => {
  const src = cloth();
  const p = lead(use(src).swatches);
  const payload = JSON.parse(question(src, p));
  const text = payload.messages[0].content[0].text;
  assert(text.endsWith(p.frame.prompt));
  assert(
    !text.includes(p.color) && !text.includes("配方") && !text.includes("0001"),
  );
  assert.equal(payload.model, "gpt-6.1-sol");
  assert(sheet(src, p).equals(sheet(src, p)));
  assert.throws(() => sheet(src, { ...p, color: "#000000" }));
  assert.throws(() =>
    question(src, { ...p, frame: { ...p.frame, prompt: "诱导答题" } }),
  );
  const vote = parseVerdict(
    '{"onCloth":true,"baseColor":false,"reason":"偏色"}',
  );
  assert(!vote.pass);
  for (const raw of [
    "null",
    '{"onCloth":"true","baseColor":true,"reason":"ok"}',
    '{"onCloth":true,"baseColor":true,"reason":""}',
  ])
    assert.throws(() => parseVerdict(raw));
  const stat = attach(
    [{ id: "a", primary: 0 }, { id: "b" }],
    [{ id: "a", answer: vote, hash: "xx" }],
  );
  assert.equal(stat.total, 2);
  assert.equal(stat.answered, 1);
  assert.equal(stat.accepted, 0);
  assert.throws(() => attach([{ id: "a", primary: 0 }], []));
});
test("1.0 · 缓存读写分开计费，保留失败请求的上界，超预算或模型不符拒发", () => {
  assert.equal(
    charge({
      prompt_tokens: 1200,
      completion_tokens: 220,
      prompt_tokens_details: { cached_tokens: 100, cache_write_tokens: 1000 },
    }),
    0.00491,
  );
  assert.equal(
    charge({
      prompt_tokens: 1,
      completion_tokens: 2,
      prompt_tokens_details: { cached_tokens: 2 },
    }),
    null,
  );
  assert.equal(
    spent([
      { reserve: 0.1 },
      { reserve: 0.1, usage: { prompt_tokens: 1000, completion_tokens: 400 } },
    ]),
    0.106,
  );
  const body = JSON.stringify({
    model: "gpt-6.1-sol",
    max_completion_tokens: 1200,
    messages: [{ content: [{ type: "text", text: "测试" }] }],
  });
  assert.equal(reserve([], body), allowance(body));
  assert.throws(() => reserve([{ reserve: 4.85 }], body));
  assert.throws(() => reserve([], body.replace("gpt-6.1-sol", "other")));
  assert.throws(() => reserve([], body.replace("1200", "4801")));
  assert.throws(() => reserve([], body.replace("text", "image_url")));
});
