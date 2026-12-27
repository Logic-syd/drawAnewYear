import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneBox, prepareFrames } from "../studio/autoFrame.ts";
import { dyeAlternates, dyePlan, paletteBanner } from "../studio/report.ts";
import { sceneBook } from "../studio/sceneView.ts";
import { measure, screens, validFocus } from "../studio/framing/metrics.mjs";
import { usableDye } from "../studio/palette.ts";

const size = [900, 1440];
const wearer = { id: 1, cue: "站着的女子", kind: "女子", face: [500, 220] };
const box = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
function piece(label, polygons) {
  return { owner: 1, wearer, layer: "主衣", label, tone: "红", polygons };
}
const top = piece("外衣", [box(390, 310, 230, 200)]);
const lower = piece("长裙", [box(365, 522, 266, 280)]);
const tiny = piece("衣袖", [box(505, 600, 26, 32)]);
const swatch = (g, index, sample) => ({
  garment: { ...g, index, pixels: 600, viewPixels: 5000 },
  sample,
  focus: [0, 0, ...size],
  color: "#D73026",
  mixed: "#D73026",
  score: 100,
  passed: true,
  recipe: Array(8).fill("朱砂"),
});
function prepare(regions, colors) {
  const scene = { people: [wearer], regions };
  const snapshot = structuredClone({ scene, colors });
  const result = prepareFrames(size, scene, colors, "0001");
  assert.deepEqual(
    { scene, colors },
    snapshot,
    "source geometry, colours and recipes must be immutable",
  );
  return {
    scene,
    size,
    name: "<试图>",
    folder: "0001",
    aiDyes: true,
    artwork: "data:image/jpeg;base64,QQ==",
    thumbnail: "x",
    ...result,
  };
}
test("工坊 0.9 · 最小画幅与游戏一致，重叠衣褶只计一次，网格边界一致", () => {
  assert.equal(phoneBox.width, Math.min(...screens.map((f) => f.w)));
  assert.equal(phoneBox.height, Math.min(...screens.map((f) => f.h)));
  const g = piece("上衣", [
    box(305, 315, 200, 130),
    box(315, 320, 245, 210),
    box(315, 320, 245, 210),
    [
      [410, 300],
      [470, 370],
      [190, 540],
    ],
  ]);
  const {
    frames: [f],
  } = prepare([g], []);
  const m = measure(size, f.focus, g.polygons, wearer.face);
  assert.equal(f.areaPercent, Math.round(m.fraction * 10000) / 100);
  assert.equal(f.displayArea, Math.round(m.pixels * 100) / 100);
  assert.equal(f.file, undefined);
  assert(validFocus(size, f.focus));
});

test("工坊 0.9 · 同画不同层独立取景，未取色衣物保留位置，顺序按衣物编号", () => {
  const colors = [swatch(lower, 2, [460, 900]), swatch(top, 0, [464, 571])];
  const row = prepare([top, tiny, lower], colors);
  const { frames, swatches } = row;
  assert.equal(frames.length, 3);
  assert.equal(frames[1].file, undefined);
  assert.equal(frames[1].localSample, undefined);
  assert.equal(frames[1].prompt, "站着的女子身上的衣袖");
  assert.notDeepEqual(frames[0].focus, frames[2].focus);
  assert.deepEqual(
    frames.map((f) => f.file),
    ["0001/frames/1.png", undefined, "0001/frames/3.png"],
  );
  for (const [i, p] of swatches.entries()) {
    const f = frames[p.garment.index];
    assert.deepEqual(p.focus, f.focus);
    assert.deepEqual(p.selectionFocus, colors[i].focus);
    assert.deepEqual(p.recipe, colors[i].recipe);
    assert.deepEqual(p.sample, colors[i].sample);
    assert.deepEqual(
      p.frame.localSample.map((n, k) => n + f.focus[k]),
      p.sample,
    );
  }
  assert.equal(dyePlan([row]).length, 1);
  assert.equal(dyeAlternates([row], dyePlan([row])).length, 1);
});
test("工坊 0.9 · 画幅本已饱满则复用底图，圈贴边时保留识别并阻止出题", () => {
  const robe = piece("外袍", [box(10, 50, 970, 940)]);
  const center = prepare([robe], [swatch(robe, 0, [441, 671])]);
  assert.equal(center.frames[0].mode, "full");
  assert.equal(center.frames[0].file, "0001/image.png");
  assert.deepEqual(center.frames[0].focus, [0, 0, ...size]);
  for (const sample of [
    [1, 10],
    [897, 540],
    [400, 1439],
    [400, 1441],
  ]) {
    const row = prepare([robe], [swatch(robe, 0, sample)]);
    assert(!usableDye(row.swatches[0]));
    assert.equal(row.frames[0].warning, "白圈靠边");
    assert.equal(row.frames[0].file, undefined);
    assert.equal(row.scene.regions[0].excluded, undefined);
    assert.equal(dyePlan([row]).length, 0);
    assert.equal(dyeAlternates([row], []).length, 0);
  }
});
test("工坊 0.9 · 小衣物不能占首选，即使是唯一有配方的候选也可从备选找回", () => {
  const row = prepare([tiny], [swatch(tiny, 0, [463, 877])]);
  assert(row.frames[0].small);
  assert(usableDye(row.swatches[0]));
  assert.equal(dyePlan([row]).length, 0);
  assert.equal(dyeAlternates([row], []).length, 1);
  const html = paletteBanner([], [row]);
  assert.match(html, /同画备选/);
  assert.match(html, /衣物偏小/);
  assert(!html.includes("<试图>"));
  const both = prepare(
    [tiny, top],
    [swatch(tiny, 0, [463, 877]), swatch(top, 1, [464, 571])],
  );
  const plan = dyePlan([both]);
  assert.equal(plan[0].garment.index, 1);
  assert.equal(dyeAlternates([both], plan)[0].garment.index, 0);
});
test("工坊 0.9 · 一幅图只嵌入一份题面预览，名称、提示与样式均不能插入脚本", () => {
  const g = { ...top, wearer: { ...wearer, cue: '<script>"人"' } };
  const row = prepare([g, lower], [swatch(g, 0, [450, 590])]);
  const html = sceneBook([row], dyePlan([row]));
  assert.equal(html.split(row.artwork).length, 2);
  assert.match(html, /&lt;script&gt;/);
  assert(!html.includes("<script>"));
  const unsafe = sceneBook(
    [{ ...row, artwork: row.artwork + "</style><script>" }],
    [],
  );
  assert(!unsafe.includes("<script>"));
  assert.equal(prepare([], []).frames.length, 0);
});
