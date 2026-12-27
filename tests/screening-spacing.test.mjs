import assert from "node:assert/strict";
import test from "node:test";
import { mix, pigments } from "../src/core.ts";
import { compareColors, spacing } from "../studio/screening/spacing.mjs";
const work = (id, taps) => ({
  id,
  title: "测试色",
  color: mix(taps),
  recipe: taps.map((t) => pigments[t]),
});
test("同色重复与相近题的相邻提示分开记录，不因近色删题", () => {
  const a = work("a", [0, 0, 1]),
    b = work("b", [0, 0, 1]),
    c = work("c", [3, 3, 6]);
  const copy = structuredClone([a, b, c]);
  assert.equal(compareColors(a, b).collides, true);
  assert.equal(compareColors(a, c).collides, false);
  assert.equal(compareColors(a, b).reuse, 100);
  const report = spacing([], [a, b, c]);
  assert.equal(report.pairs.length, 3);
  assert.equal(report.pairs.filter((t) => t.collides).length, 1);
  assert.equal(report.best.sequence[1].id, "c");
  assert.deepEqual([a, b, c], copy);
  assert.equal(spacing([], [a, b]).best, null);
  assert.equal(spacing([a, b], [c]).pairs.length, 2);
  assert.throws(() => spacing([a], [a]));
  assert.throws(() => spacing([a], [{ ...c, recipe: ["无效"] }]));
});
test("同色系的深浅不同可同时留，不意味着一份配方能双双得分", () => {
  const a = work("a", [0, 0, 0, 4]),
    b = work("b", [0, 0, 0, 6]);
  const result = compareColors(a, b);
  assert(result.avoid);
  assert(result.reuse < 99);
  assert(result.reverse < 99);
  assert(!result.collides);
});

import { retention } from "../studio/screening/retention.mjs";
test("重识只在同人同衣同色系时计参考配方复用，基准轮、未收和改问别件单列", () => {
  const p = {
    ...work("p", [2, 2, 2, 6]),
    garment: {
      label: "上衣",
      wearer: { face: [300, 200] },
      polygons: [
        [
          [100, 240],
          [450, 240],
          [450, 530],
          [100, 530],
        ],
      ],
    },
  };
  const same = structuredClone(p);
  const viewer = structuredClone(p);
  viewer.garment.wearer.face = [580, 220];
  const different = structuredClone(p);
  different.garment.label = "长裙";
  const tint = {
    ...p,
    color: mix([2, 2, 2, 2, 6]),
    recipe: [2, 2, 2, 2, 6].map((i) => pigments[i]),
  };
  const runs = [p, undefined, same, different, viewer, tint].map((p, n) => ({
    n,
    rows: [{ id: "A", p }],
  }));
  const result = retention(runs, (n) => (n === 5 ? "small" : "base"));
  assert.deepEqual(result.base, {
    total: 4,
    missing: 1,
    changed: 2,
    comparable: 1,
    exact: 1,
    passes: 1,
    different: 0,
  });
  assert.equal(result.scaled.comparable, 1);
  assert.equal(result.scaled.different, 1);
  assert.deepEqual(
    result.sample[0].checks.map((t) => t.state),
    ["missing", "passes", "changed", "changed", "different"],
  );
  assert.throws(() =>
    retention([runs[0], { n: 2, rows: [{ id: "B", p }] }], () => "base"),
  );
});
