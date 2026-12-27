// Compare the *exported* colours. This script neither rejects a painting
// nor feeds back into the selector. A different lightness or garment can
// give two attractive questions even when their hue is very close.
import assert from "node:assert/strict";
import {
  eligible,
  lab,
  scoreDistance,
  score,
  mix,
  pigments,
} from "../../src/core.ts";
import { limits, recipeOverlap } from "../palette.ts";

export function compareColors(p, q) {
  const [l, a, b] = lab(p.color),
    [m, u, v] = lab(q.color);
  const c = Math.hypot(a, b),
    d = Math.hypot(u, v);
  const distance = Math.hypot(l - m, a - u, b - v);
  const angle =
    c * d === 0
      ? null
      : (Math.acos(Math.min(1, Math.max(-1, (a * u + b * v) / (c * d)))) *
          180) /
        Math.PI;
  const overlap = recipeOverlap(p.recipe, q.recipe);
  const hue =
    angle !== null && angle < 30 && Math.min(c, d) >= limits.mutedChroma;
  const from = (entry) =>
    mix(
      entry.recipe.map((name) => {
        const i = pigments.indexOf(name);
        assert(i >= 0, "无效颜料");
        return i;
      }),
    );
  return {
    p: p.id,
    q: q.id,
    distance,
    angle,
    overlap,
    reuse: score(from(p), q.color),
    reverse: score(from(q), p.color),
    // Necessary, not sufficient. By the triangle inequality, a common
    // mix must be at least distance/2 away from at least one target.
    collides: eligible(scoreDistance(distance / 2)),
    avoid:
      hue ||
      distance < limits.neighborDistance ||
      overlap > limits.neighborOverlap,
  };
}
const short = (t) => ({
  id: t.id,
  title: t.title,
  color: t.color,
  steps: t.recipe.length,
});
export function spacing(existing, fresh) {
  assert(fresh.length > 0 && fresh.length <= 10, "只对本批小样排序");
  const all = [...existing, ...fresh];
  const index = new Map(all.map((t) => [t.id, t]));
  assert.equal(index.size, all.length);
  for (const t of all) {
    assert(/^#[0-9a-f]{6}$/i.test(t.color) && t.recipe.length > 0);
    assert(eligible(compareColors(t, t).reuse), t.id + " 配方没有通过游戏验证");
  }
  const pairs = fresh.flatMap((p, i) =>
    [...existing, ...fresh.slice(0, i)].map((q) => compareColors(p, q)),
  );
  const closest = fresh.map((p) => {
    const near = pairs
      .filter((t) => t.p === p.id || t.q === p.id)
      .sort((a, b) => a.distance - b.distance)[0];
    if (!near) return short(p);
    const q = index.get(near.p === p.id ? near.q : near.p);
    const { reuse, reverse, distance } = compareColors(p, q);
    return { ...short(p), nearest: short(q), gap: distance, reuse, reverse };
  });
  const duo = pairs
    .filter((t) => !existing.some((q) => q.id === t.q))
    .sort((a, b) => a.distance - b.distance);
  const adj = fresh.slice(1).map((p, i) => compareColors(fresh[i], p));
  const conflict = fresh.map((p) =>
    fresh.map((q) => p !== q && compareColors(p, q).avoid),
  );
  // With a small batch we can search all non-repeating orders. Prefer a
  // short opening followed by at least two unrelated colours. If spacing
  // is impossible, keep the questions and report that no order was found.
  let best = null;
  function visit(order, set, cost) {
    if (best && cost >= best.metric) return;
    const n = order.length;
    if (n === fresh.length) {
      best = { sequence: order.map((i) => short(fresh[i])), metric: cost };
      return;
    }
    for (let i = 0; i < fresh.length; i++) {
      if (set & (1 << i) || (n && conflict[i][order[n - 1]])) continue;
      let extra = n ? 0 : Math.max(0, fresh[i].recipe.length - 12) * 10;
      if (n > 1 && conflict[i][order[n - 2]]) extra += 1;
      if (n > 2 && conflict[i][order[n - 3]]) extra += 0.2;
      visit([...order, i], set | (1 << i), cost + extra);
    }
  }
  visit([], 0, 0);
  return { limits, closest, duo, adj, best, pairs, all: all.map(short) };
}
