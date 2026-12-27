import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { strFromU8 } from "fflate";
import { lock, protocol, choose } from "../studio/fabric/protocol.mjs";
import {
  curate,
  rankWithin,
  lead,
  risks,
  recommended,
  arrange,
} from "../studio/fabric/select.ts";
import { painting, examine } from "../studio/fabric/texture.ts";
import {
  identity,
  screen,
  readyFiles,
  questions,
} from "../studio/fabric/screen.ts";
import { prepareFrames } from "../studio/autoFrame.ts";
import { curate as old } from "../studio/curate.ts";
import { hex } from "../studio/analyze.ts";
import { reserve, spent, ledger } from "../studio/selection/budget.mjs";
import { pigments } from "../src/core.ts";
import { replay } from "../studio/strokeCheck.mjs";
import { magnify, parseDetail } from "../studio/fabric/detail.mjs";

const size = [192, 288];
const wearer = { kind: "女子", id: 1, cue: "站在窗边的女子", face: [500, 220] };
const box = (x, y, w, h) => [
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
  polygons: [box(160, 280, 700, 535)],
};
const scene = { people: [wearer], regions: [g] };
const frame = prepareFrames(size, scene, [], "0001").frames;
function picture(fn) {
  const [width, height] = size,
    data = new Uint8Array(width * height * 4);
  const colors = new Map();
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const h = fn(x, y);
      if (!colors.has(h))
        colors.set(h, [...Buffer.from(h.slice(1), "hex"), 255]);
      data.set(colors.get(h), 4 * (x + y * width));
    }
  return { width, height, data };
}
const paper = "#DEC894",
  pink = "#CC9C85",
  gold = "#B29B27";
const src = picture((x, y) =>
  x < 31 || x > 163 || y < 81 || y > 233
    ? paper
    : x % 38 === 0 || y % 48 === 0
      ? gold
      : pink,
);
let sample;
function swatch() {
  sample ??= lead(curate(src, scene, frame, "0001").swatches);
  return structuredClone(sample);
}
test("1.1 · 生产选色不读取标注、文件身份或评分记录，原版请求与费用保持封存", () => {
  assert.match(lock(), /^[0-9a-f]{64}$/);
  for (const name of ["texture", "select"]) {
    const code = readFileSync("studio/fabric/" + name + ".ts", "utf8");
    assert.doesNotMatch(
      code,
      /tests\/|reference\.json|[AML]\d\d\b|\.title\b|\.source\b|\.split\b|\.notes\b|\.ref\b|\.primary\b|\.file\.includes|\.representative\b|fetch\(/,
    );
  }
  const rows = Array.from({ length: 45 }, (_, i) => ({ pixels: String(i) }));
  assert.equal(choose(rows).length, 24);
  assert.deepEqual(choose(rows), choose(rows.reverse()));
  assert.equal(spent(ledger()), protocol.budget.previousUSD);
  const body = JSON.stringify({
    model: protocol.model,
    max_completion_tokens: 1200,
    messages: [{ content: [{ type: "text", text: "复看" }] }],
  });
  assert.throws(() => reserve([], body, 0));
  assert.throws(() => reserve([], body, NaN));
  assert.throws(() =>
    reserve(
      [{ reserve: 1.47 }],
      body,
      protocol.budget.stopUSD - spent(ledger()),
    ),
  );
});
test("1.1 · 近色暗褶不挖洞，绣线不会被当成整件。重命名不换色，原画和题干不变", () => {
  const copy = structuredClone({ src, scene, frame });
  const previous = old(src, scene, frame, "0001");
  const p = swatch(),
    renamed = lead(curate(src, scene, frame, "different").swatches);
  assert.deepEqual({ src, scene, frame }, copy);
  assert.equal(p.color, pink);
  assert.equal(p.frame.prompt, previous.frames[0].prompt);
  assert.deepEqual(p.frame.focus, previous.frames[0].focus);
  assert.deepEqual(p.sample, renamed.sample);
  assert(
    p.fabric.support > 0.8 && p.fabric.interior > 0.95 && p.fabric.ring > 0.75,
  );
  assert(recommended(p));
  const [x, y] = p.sample;
  assert.equal(hex(src.data, 4 * (x + y * src.width)), p.color);
  assert.equal(
    replay(
      p,
      p.recipe.map((k) => [pigments.indexOf(k), false]),
    ).rating,
    p.score,
  );
  for (const kind of ["男子", "孩童", "未明"]) {
    const other = { ...wearer, kind };
    assert.equal(
      curate(
        src,
        { people: [other], regions: [{ ...g, wearer: other }] },
        frame,
        "0001",
      ).swatches.length,
      0,
    );
  }
});
test("1.1 · 白圈压线时从同一件衣物的真实像素重新取色和验算", () => {
  const p = swatch();
  const oldPoint = [60, 155];
  const art = picture((x, y) =>
    Math.hypot(x - 60, y - 155) < 12 && (x !== 60 || y !== 155) ? gold : pink,
  );
  p.sample = oldPoint;
  const q = examine(painting(art, scene), p);
  assert.deepEqual(q.fabric.original, { sample: oldPoint, color: pink });
  assert.notDeepEqual(q.sample, oldPoint);
  assert.equal(
    q.color,
    hex(art.data, 4 * (q.sample[0] + q.sample[1] * art.width)),
  );
  assert.deepEqual(
    q.frame.localSample,
    q.sample.map((v, k) => v - q.frame.focus[k]),
  );
  assert(q.fabric.ring > 0.9 && q.fabric.core > 0.9);
  assert(q.recipe.length >= 7 && q.recipe.length <= 20 && q.score >= 99);
  const shadow = picture((x) => (x < 100 ? "#AB7E69" : pink));
  const fabric = painting(shadow, scene);
  assert.equal(fabric.people[60 + 150 * 192], 1);
  assert.equal(fabric.people[125 + 150 * 192], 1);
  assert.equal(fabric.people[1], 0);
});
test("1.1 · 同人比较，衣层优先级不会让鲜艳小物或另一人的衣服抢走题目", () => {
  const coat = swatch(),
    skirt = swatch();
  Object.assign(coat.garment, {
    layer: "外罩",
    label: "外衣",
    tone: "棕",
    index: 0,
  });
  Object.assign(coat.fabric, { ground: 0.65, support: 0.44 });
  Object.assign(coat.cloth, { rank: 35, separation: 0.012 });
  Object.assign(skirt.garment, { layer: "下装", label: "长裙", index: 1 });
  Object.assign(skirt.fabric, { ground: 0.07, support: 0.88 });
  Object.assign(skirt.cloth, { rank: 24, separation: 0.12 });
  const pair = [coat, skirt];
  rankWithin(pair);
  assert.equal(lead(pair), skirt);
  rankWithin(pair.reverse());
  assert.equal(lead(pair), skirt);
  skirt.garment.owner = 2;
  rankWithin(pair);
  assert.equal(lead(pair), coat);
  skirt.garment.owner = 1;
  skirt.garment.pixels = Math.round(coat.garment.pixels / 6);
  rankWithin(pair);
  assert.equal(lead(pair), coat);
  const mixed = { ...scene, regions: [g, { ...g, owner: 2 }] };
  const overlapping = examine(painting(src, mixed), coat);
  assert(risks(overlapping).some((r) => r.includes("另一人")));
});
test("1.1 · 推荐只收首选，暂缓、无题和重复分别记录。缺题图无法打包", async () => {
  const p = { ...swatch(), folder: "0001", source: "=一幅,图.jpg" };
  const risky = structuredClone({ ...p, folder: "0002" });
  risky.fabric.ring = 0.2;
  risky.fabric.reasons = risks(risky);
  assert(!recommended(risky));
  const palette = arrange([p, risky]);
  const key = p.frame.file.slice(5);
  const rows = [
    {
      folder: "0001",
      name: p.source,
      files: { [key]: new Uint8Array([33, 55]) },
      reason: "",
    },
    { folder: "0002", name: "乙", reason: "" },
    { folder: "0003", name: "丙", reason: "无合适人物" },
    { folder: "0004", name: "丁", reason: "重复", duplicateOf: "0001" },
  ];
  assert.deepEqual(screen(rows, palette).counts, {
    ready: 1,
    held: 1,
    missing: 1,
    duplicate: 1,
  });
  assert.throws(() => readyFiles([], palette));
  const files = readyFiles(rows, palette);
  assert.deepEqual(Object.keys(files), [
    "palette.json",
    "questions.csv",
    p.frame.file,
  ]);
  assert.equal(JSON.parse(strFromU8(files["palette.json"])).length, 1);
  assert.match(strFromU8(files["questions.csv"]), /"'=一幅,图.jpg"/);
  assert.match(
    strFromU8(questions(palette, [], true)),
    /白圈内混入了较多其他颜色/,
  );
  assert.equal(
    await identity(new File(["123"], "a")),
    await identity(new File(["123"], "b")),
  );
  assert.notEqual(
    await identity(new File(["123"], "a")),
    await identity(new File(["124"], "a")),
  );
});

test("1.1 · 局部试验需要四项都通过，色条必须与原图像素相同", () => {
  const good = {
    person: true,
    piece: true,
    prominent: true,
    dye: true,
    reason: "白圈在上衣中间",
  };
  const parse = (row) => parseDetail(JSON.stringify(row));
  assert(parse(good).pass);
  for (const field of ["person", "piece", "prominent", "dye"]) {
    assert(!parse({ ...good, pass: true, [field]: false }).pass);
    assert.throws(() => parse({ ...good, [field]: "是" }));
    assert.throws(() => parse({ ...good, [field]: undefined }));
  }
  assert.throws(() => parse({ ...good, reason: "" }));
  const item = swatch();
  assert.throws(() => magnify(src, { ...item, color: gold }));
  assert.deepEqual(
    [...magnify(src, item).subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
  );
});
