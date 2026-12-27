// Check the sequences in the actual downloaded archives using the same
// distance and contact-count overlap as the game import, independently.
import assert from "node:assert/strict";
import { join } from "node:path";
import { lab } from "../../src/core.ts";
import { recipeOverlap, limits } from "../palette.ts";
import { read } from "../portrait/cache.mjs";
import { arrange } from "./select.ts";
import { root } from "../selection/capture.mjs";
import { series } from "./protocol.mjs";

const rules = read(join(root, "tests/fabric/order-protocol.json"));
function count(list) {
  return list.slice(1).filter((p, i) => {
    const q = list[i],
      a = lab(p.color),
      b = lab(q.color);
    return (
      Math.hypot(...a.map((v, k) => v - b[k])) < limits.neighborDistance ||
      recipeOverlap(p.recipe, q.recipe) > limits.neighborOverlap
    );
  }).length;
}
export function checkOrder(n, rows) {
  const dir = join(series(n), "browser");
  const palette = read(join(dir, "palette.json"));
  const ready = read(join(dir, "ready.json"));
  const decisions = read(join(dir, "screening.json"));
  const entry = (p) => rows[Number(p.folder) - 1];
  const only = (list) => list.filter((p) => entry(p).ready);
  const list = arrange(palette);
  assert.deepEqual(only(palette), ready);
  for (const [k, p] of palette.entries()) {
    const row = entry(p);
    assert.equal(decisions.items[Number(p.folder) - 1].question, k + 1);
    const item = row.items.find((q) => q.primary);
    for (const name of [
      "sample",
      "recipe",
      "color",
      "garment",
      "score",
      "fabric",
    ])
      assert.deepEqual(p[name], item[name]);
  }
  const before = [count(list), count(only(list))],
    after = [count(palette), count(ready)];
  assert.deepEqual(rules.before[n - 1], before, n + " 旧版题单排序发生变动");
  assert.deepEqual(after, [
    decisions.adjacent.all.length,
    decisions.adjacent.ready.length,
  ]);
  assert(after.every((v, k) => v <= before[k]));
  return { before, after, full: palette.length, ready: ready.length };
}
