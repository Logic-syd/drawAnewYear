import test from "node:test";
import assert from "node:assert/strict";
import { lab, pigments, mix, score } from "../src/core.ts";
import { hex } from "../studio/analyze.ts";
import { painting, examine } from "../studio/fabric/texture.ts";
import { placeMarker } from "../studio/screening/adapter.ts";
import { markerPreference } from "../studio/screening/placement.ts";
import { dyeRecipe } from "../studio/dyeRecipe.ts";

const rect = (x, y, u, v) => [
  [x, y],
  [u, y],
  [u, v],
  [x, v],
];
function portrait({
  target = "#DC9A2D",
  upper = target,
  label = "外袍",
  sample = [97, 214],
  other = false,
  folds,
} = {}) {
  const width = 196,
    height = 256;
  const src = {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  };
  const [light, toneA, toneB] = lab(target);
  const wearer = { id: 1, kind: "女子", face: [500, 160], cue: "端坐的女子" };
  const g = {
    owner: 1,
    wearer,
    label,
    layer: label === "外袍" ? "主衣" : "下装",
    index: 0,
    pixels: 6200,
    polygons: [rect(130, 250, 870, 935)],
    screening: { reason: "", metrics: { light, toneA, toneB }, folds },
  };
  const regions = [g];
  if (other) regions.push({ owner: 2, polygons: [rect(130, 250, 870, 690)] });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      // The part above the lap may be covered by an embroidered central badge.
      const color = y < 176 ? (x > 76 && x < 120 ? "#221414" : upper) : target;
      src.data.set(
        [...Buffer.from(color.slice(1), "hex"), 255],
        4 * (x + y * width),
      );
    }
  const art = painting(src, { people: [wearer], regions });
  const solution = dyeRecipe(target);
  assert(solution);
  const p = examine(art, {
    color: target,
    passed: true,
    sample,
    recipe: solution.steps.map((i) => pigments[i]),
    mixed: solution.color,
    score: solution.score,
    frame: {
      index: 0,
      owner: 1,
      prompt: wearer.cue + "身上的" + label,
      file: "frames/1.png",
      focus: [13, 22, 170, 230],
      localSample: [sample[0] - 13, sample[1] - 22],
      small: false,
      displayArea: 6200,
    },
    garment: g,
    cloth: {
      coverage: 0.7,
      patch: 1,
      affinity: 0.97,
      contrast: 1,
      rank: 75,
      breadth: 1,
      separation: 0.1,
    },
  });
  assert.deepEqual(p.sample, sample);
  p.fabric.basis = "大袖和袍身是同一种颜色";
  p.fabric.rank = 86;
  return { src, p, art, g };
}
function relocated(input) {
  const { src, art, p, g } = input;
  const before = structuredClone(p);
  const q = placeMarker(src, () => art, p, g);
  assert.deepEqual(p, before);
  assert.notDeepEqual(q.sample, p.sample);
  const [x, y] = q.sample;
  assert(y < 155 && Math.abs(x - 98) >= 25);
  assert.equal(q.garment, g);
  assert.deepEqual(q.frame.focus, p.frame.focus);
  assert.equal(q.frame.prompt, p.frame.prompt);
  assert.deepEqual(q.frame.localSample, [x - 13, y - 22]);
  assert(q.frame.margin >= 10);
  assert.equal(q.color, hex(src.data, 4 * (x + y * src.width)));
  assert.equal(q.fabric.rank, 86);
  assert.equal(q.fabric.basis, p.fabric.basis);
  assert.deepEqual(q.fabric.reasons, []);
  assert.deepEqual(q.fabric.original, { sample: p.sample, color: p.color });
  assert.equal(mix(q.recipe.map((i) => pigments.indexOf(i))), q.mixed);
  assert.equal(q.score, score(q.color, q.mixed));
  assert(q.score >= 99 && q.recipe.length >= 7 && q.recipe.length <= 20);
  assert.equal(
    placeMarker(src, () => art, q, g),
    q,
  );
  return q;
}
test("整袍移到补子旁的上臂，圈心、局部坐标与配方来自新像素", () => {
  const q = relocated(portrait({ upper: "#DD992E" }));
  assert.equal(q.color, "#DD992E");
});
test("同色衣片可移点保留原色，不能取另一人的同色袖子或改选手上饰物", () => {
  assert.equal(relocated(portrait()).color, "#DC9A2D");
  for (const opt of [{ other: true }, { upper: "#32447B" }]) {
    const { src, p, art, g } = portrait(opt);
    assert.equal(
      placeMarker(src, () => art, p, g),
      p,
    );
  }
});
test("裙裤优先同件衣料的外侧，题目明确取下摆或裤脚时保留", () => {
  for (const label of ["长裙", "裤装", "绿色下装"])
    relocated(portrait({ label }));
  for (const label of ["裙摆", "裤脚", "衣袖", "下摆"]) {
    const { src, p, g } = portrait({ label });
    assert.equal(
      placeMarker(src, () => assert.fail("不必重扫"), p, g),
      p,
    );
  }
});
test("已有合适的袖面、裤侧和举袖姿态不动，低处有清楚布面仍可出题", () => {
  for (const opt of [
    { sample: [56, 109] },
    { label: "裤装", sample: [56, 123] },
  ]) {
    const { src, p, g } = portrait(opt);
    assert.equal(markerPreference(src, p, g), undefined);
  }
  const { src, p, g } = portrait({ sample: [56, 160] });
  const raised = {
    ...g,
    wearer: { ...g.wearer, face: [505, 515] },
    polygons: [rect(130, 130, 870, 935)],
  };
  assert.equal(markerPreference(src, p, raised), undefined);
  assert.equal(markerPreference(src, p, { ...g, excluded: "旁人" }), undefined);
  assert.equal(markerPreference(src, { ...p, passed: false }, g), undefined);
  assert.equal(markerPreference(src, p, { ...g, owner: 3 }), undefined);
});
test("叠穿时不能移到被取样范围排除的上半片", () => {
  const { src, p, art, g } = portrait();
  const narrow = { ...g, polygons: [rect(130, 690, 870, 935)] };
  const q = placeMarker(src, () => art, p, narrow);
  assert(q.sample[1] >= 176);
});
test("深浅衣褶仍然需要通过专用的同色相和实色检查", () => {
  const [light, a, b] = lab("#DC9A2D");
  const folds = {
    light,
    hue: (Math.atan2(b, a) * 180) / Math.PI,
    chroma: Math.hypot(a, b),
    background: 0.01,
    base: 0.8,
    local: 0.9,
  };
  const q = relocated(portrait({ folds }));
  assert.equal(q.fabric.method, "folds");
  assert(q.fabric.hueCore >= 0.7 && q.fabric.exactRing >= 0.32);
});
