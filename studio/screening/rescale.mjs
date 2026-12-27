// Isolate resampling from the model. Hold question IDs, garment choice
// and reference recipes fixed. Only the pixel under the same point may
// change. This is diagnostic; no new question is proposed.
import assert from "node:assert/strict";
import { eligible, score, Game, pigments } from "../../src/core.ts";
import { collectAll, restoredIds } from "./candidate.mjs";

export function pixelAt(sample, original, src) {
  const point = sample.map((v, i) => {
    const axis = i ? "height" : "width";
    assert(Number.isInteger(v) && v >= 0 && v < original[axis]);
    // Transfer the centre of the original pixel, not its top-left corner.
    return Math.floor(((v + 0.5) * src[axis]) / original[axis]);
  });
  const ptr = 4 * (point[1] * src.width + point[0]);
  assert.equal(src.data[ptr + 3], 255);
  const color =
    "#" +
    Buffer.from(src.data.subarray(ptr, ptr + 3))
      .toString("hex")
      .toUpperCase();
  return { point, color };
}

export function samePoint(rows, imagesByMode) {
  const snapshot = collectAll(rows);
  const source = new Map(imagesByMode.base.map((t) => [t.id, t.src]));
  const fixed = rows.filter((t) => t.p);
  return Object.entries(imagesByMode).map(([mode, images]) => {
    const crop = fixed.map(({ id, p }) => {
      const original = source.get(id);
      const src = images.find((t) => t.id === id).src;
      assert.deepEqual(p.selectionFocus, [
        0,
        0,
        original.width,
        original.height,
      ]);
      const { color, point } = pixelAt(p.sample, original, src);
      const rating = score(p.mixed, color);
      const game = new Game(undefined, [
        { id, measuredOpening: true, parts: [{ color }] },
      ]);
      for (const pigment of p.recipe) game.add(pigments.indexOf(pigment));
      game.confirm();
      assert.equal(game.result?.rating, rating);
      assert.equal(game.result.color, p.mixed);
      return {
        id,
        point,
        color,
        original: p.color,
        rating,
        exact: color === p.color,
        passes: eligible(rating),
      };
    });
    crop.sort((a, b) => a.id.localeCompare(b.id));
    const restore = restoredIds(
      crop.map(({ id, color }) => ({ id, p: { color } })),
      snapshot,
    );
    const results = crop.map((t) => ({ ...t, restored: restore.has(t.id) }));
    for (const t of results) {
      if (t.restored) assert(t.passes);
      if (t.exact) assert(t.restored);
      if (mode === "base") assert(t.exact && t.restored);
    }
    const count = (k) => results.filter((t) => t[k]).length;
    return {
      mode,
      total: results.length,
      exact: count("exact"),
      passes: count("passes"),
      restored: restore.size,
      results,
    };
  });
}
