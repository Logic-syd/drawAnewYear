// Filtering out deferred questions can place nearly identical colours or
// recipes together. Ordering happens after selection, never in the sampler.
import { lab } from "../../src/core.ts";
import { limits, recipeOverlap } from "../palette.ts";
import { recommended } from "./select.ts";
import type { Textile } from "./texture.ts";

type Entry = Pick<Textile, "color" | "recipe">;
export function near(a: Entry, b: Entry) {
  const u = lab(a.color),
    v = lab(b.color);
  const distance = Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]);
  const overlap = recipeOverlap(a.recipe, b.recipe);
  return {
    distance,
    overlap,
    conflict:
      distance < limits.neighborDistance || overlap > limits.neighborOverlap,
  };
}
export function neighbors<T extends Entry>(list: T[]) {
  return list.slice(1).flatMap((b, i) => {
    const a = list[i],
      rel = near(a, b);
    return rel.conflict ? [{ a, b, ...rel }] : [];
  });
}

export function spaceBatch<T extends Textile>(list: T[]): T[] {
  const n = list.length;
  if (n < 3 || !list.some((p) => p.fabric)) return list;
  const ready = list.map(recommended),
    ids = list.map((_, i) => i);
  const remaining = ids.filter((i) => ready[i]);
  const before = neighbors(list).length,
    filtered = neighbors(list.filter(recommended)).length;
  if (!before && !filtered) return list;
  // Scarce compatible partners go first. Array order breaks ties so one
  // batch has the same numbering in the app, report and both downloads.
  const allowed = new Int32Array(n);
  const fits = (i: number, j: number) => !near(list[i], list[j]).conflict;
  for (const i of remaining)
    for (const j of remaining)
      if (i < j && fits(i, j)) {
        allowed[i]++;
        allowed[j]++;
      }
  const out: number[] = [];
  while (remaining.length) {
    const last = out[out.length - 1];
    let best = Infinity,
      index = 0;
    for (const [j, i] of remaining.entries()) {
      const score = allowed[i] + (last !== undefined && !fits(last, i) ? n : 0);
      if (score < best) {
        best = score;
        index = j;
      }
    }
    const [chosen] = remaining.splice(index, 1);
    out.push(chosen);
    for (const j of remaining) if (fits(chosen, j)) allowed[j]--;
  }
  // Reinsert held questions into the least disruptive gaps without
  // changing the recommended subsequence. Never drop an awkward colour.
  const cost = (a: number, b: number) =>
    a === undefined || b === undefined ? 0 : Number(!fits(a, b));
  for (const i of ids) {
    if (ready[i]) continue;
    let best = Infinity,
      index = 0;
    for (let k = 0; k <= out.length; k++) {
      const left = out[k - 1],
        right = out[k];
      const score =
        cost(left, i) +
        cost(i, right) -
        cost(left, right) +
        Math.abs(k - i) / (n + 1);
      if (score < best) {
        best = score;
        index = k;
      }
    }
    out.splice(index, 0, i);
  }
  const result = out.map((i) => list[i]);
  const after = neighbors(result).length,
    subset = neighbors(result.filter(recommended)).length;
  // Greedy ordering is not a guarantee. A batch of only similar swatches
  // stays intact, including the original order when there's no improvement.
  return after <= before &&
    subset <= filtered &&
    (after < before || subset < filtered)
    ? result
    : list;
}
