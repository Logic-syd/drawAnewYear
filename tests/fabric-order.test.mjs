import assert from "node:assert/strict";
import { test } from "node:test";
import { neighbors, spaceBatch, near } from "../studio/fabric/order.ts";
import { recommended } from "../studio/fabric/select.ts";
import { pigments } from "../src/core.ts";
const palette = [
  "#CFA223",
  "#347995",
  "#C1A32A",
  "#206F50",
  "#80354E",
  "#2C2F3A",
  "#745433",
  "#2F3244",
];
const entry = (i, key, ready = true) => ({
  folder: String(i),
  color: palette[key],
  recipe: Array(9).fill(pigments[key]),
  passed: true,
  score: 99.5,
  garment: { pixels: 1044 },
  fabric: { reasons: ready ? [] : ["暂缓"] },
});
const score = (xs) => [
  neighbors(xs).length,
  neighbors(xs.filter(recommended)).length,
];
test("1.1 · 暂缓题原本隔开的近色，整批和推荐包分别查", () => {
  const rows = [
    entry(0, 0),
    entry(1, 1, false),
    entry(2, 2),
    entry(3, 3),
    entry(4, 4),
  ];
  assert.deepEqual(score(rows), [0, 1]);
  assert.deepEqual(score(spaceBatch(rows)), [0, 0]);
  const p = entry(0, 0),
    q = { ...entry(1, 3), recipe: p.recipe };
  assert(near(p, q).conflict);
  assert(near(p, entry(2, 2)).conflict);
  assert(!near(p, entry(3, 1)).conflict);
});
test("1.1 · 全部同色也不删题。单题和无推荐仍能导出", () => {
  for (const size of [0, 1, 2, 7, 150]) {
    const rows = Array.from({ length: size }, (_, i) => entry(i, 2));
    assert.deepEqual(spaceBatch(rows), rows);
    const other = rows.map((p) => entry(p.folder, 3, false));
    assert.deepEqual(spaceBatch(other), other);
  }
});
test("1.1 · 顺序可复现，两份题单近色均不增加，颜色、配方、分档和身份不变", () => {
  let seed = 812;
  const next = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let trial = 0; trial < 35; trial++) {
    const rows = Array.from({ length: 5 + next(27) }, (_, i) =>
      entry(i, next(palette.length), next(4) > 0),
    );
    const snapshot = structuredClone(rows);
    const result = spaceBatch(rows);
    assert.deepEqual(rows, snapshot);
    assert.deepEqual(spaceBatch(rows), result);
    assert.deepEqual(
      result.slice().sort((a, b) => a.folder - b.folder),
      snapshot,
    );
    assert.deepEqual(new Set(result), new Set(rows));
    const old = score(rows);
    assert(score(result).every((v, k) => v <= old[k]));
  }
});
