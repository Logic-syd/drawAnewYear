// Diagnostic only. Two independently analysed images can pass the same
// person/garment check and still differ enough to change a player's 99%.
import assert from "node:assert/strict";
import { eligible } from "../../src/core.ts";
import { compareColors } from "./spacing.mjs";
import { sameDress } from "./consistency.mjs";
export function retention(runs, modeOf) {
  assert(runs.length > 1);
  const [base, ...other] = runs;
  const ids = new Set(base.rows.map((t) => t.id));
  assert.equal(ids.size, base.rows.length);
  assert.equal(modeOf(base.n), "base");
  for (const { rows } of other) {
    assert.equal(rows.length, ids.size);
    assert.deepEqual(new Set(rows.map((t) => t.id)), ids);
  }
  const sample = base.rows
    .filter((t) => t.p)
    .map(({ id, p }) => {
      const checks = other.map(({ n, rows }) => {
        const q = rows.find((t) => t.id === id).p;
        const raw = modeOf(n) === "base";
        if (!q) return { n, raw, state: "missing" };
        if (!sameDress([p, q]).stable) return { n, raw, state: "changed" };
        const { reuse } = compareColors(p, q);
        const state = eligible(reuse) ? "passes" : "different";
        return { n, raw, state, reuse, exact: p.color === q.color };
      });
      return { id, checks };
    });
  const stats = (list) => {
    const comparable = list.filter((t) => t.reuse !== undefined);
    const count = (state) => list.filter((t) => t.state === state).length;
    return {
      total: list.length,
      missing: count("missing"),
      changed: count("changed"),
      comparable: comparable.length,
      exact: comparable.filter((t) => t.exact).length,
      passes: count("passes"),
      different: count("different"),
    };
  };
  const observations = sample.flatMap((t) => t.checks);
  return {
    sample,
    base: stats(observations.filter((t) => t.raw)),
    scaled: stats(observations.filter((t) => !t.raw)),
  };
}
