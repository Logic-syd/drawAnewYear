// Diagnostics only. Existing annotations can validate additional clothing.
// Never search by title, supply a missing primary or suggest a model vote.
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mark } from "../selection/evidence.mjs";
import { read } from "../portrait/cache.mjs";
import { limits } from "../palette.ts";
import { recommended } from "./select.ts";
import { near } from "./order.ts";
import { imagesFor, series, protocol } from "./protocol.mjs";

export function alternatives(rows, originals, small) {
  const pairs = [];
  assert.equal(originals.length, protocol.baseline.works);
  for (const [i, t] of originals.entries()) {
    const four = rows.slice(0, 4).map((r) => r[i]);
    const targets = four[2].ref.targets;
    if (targets.length < 2) continue;
    assert(four.every((r) => r.id === t.id));
    const selected = four[2].selected.reference;
    const matches = four.map((row, k) => {
      const subject = k === 3 ? small[i] : t;
      assert.equal(subject.id, t.id);
      const pieces = new Map();
      for (const proposal of row.items
        .slice()
        .sort(
          (x, y) =>
            Number(y.primary) - Number(x.primary) ||
            (y.fabric?.rank ?? 0) - (x.fabric?.rank ?? 0),
        )) {
        const test = mark(subject.src, row, proposal);
        const j = test.reference;
        if (j < 0 || pieces.has(j)) continue;
        const { color, sample, frame, recipe, score } = proposal;
        const fraction =
          (frame.areaPercent * frame.focus[2] * frame.focus[3]) /
          (row.size[0] * row.size[1]);
        const ok =
          proposal.usable &&
          !proposal.notes.length &&
          test.evidence.pass &&
          recommended(proposal);
        pieces.set(j, {
          ok,
          primary: proposal.primary,
          color,
          sample,
          frame,
          score,
          recipe,
          reference: j,
          index: proposal.garment.index,
          label: targets[j].piece,
          fullPercent: Math.round(100 * fraction) / 100,
          notes: proposal.fabric?.reasons ?? [],
        });
      }
      return pieces;
    });
    for (const [a, first] of targets.entries())
      for (const [b, second] of targets.entries()) {
        if (a >= b || first.person !== second.person) continue;
        const rounds = matches.map((map) => {
          const pa = map.get(a),
            pb = map.get(b);
          const gap = pa && pb ? near(pa, pb).distance : null;
          return {
            parts: [pa ?? null, pb ?? null],
            distance: gap,
            ok: !!(pa?.ok && pb?.ok && gap >= limits.distance),
          };
        });
        const hasMain =
          four.every((row) => row.representative) && [a, b].includes(selected);
        const ok = hasMain && rounds.every((r) => r.ok);
        pairs.push({
          id: t.id,
          title: t.title,
          labels: [first.piece, second.piece],
          bothMain: !!(first.main && second.main),
          rounds,
          hasMain,
          ok,
        });
      }
  }
  return {
    works: originals.length,
    paired: new Set(pairs.map((p) => p.id)).size,
    pairs,
    qualified: pairs.filter((p) => p.ok).length,
    main: pairs.filter((p) => p.ok && p.bothMain).length,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const rows = [1, 2, 3, 4].map(
    (n) => read(join(series(n), "results.json")).rows,
  );
  const { pairs, ...stats } = alternatives(rows, imagesFor(1), imagesFor(4));
  console.log(stats);
  console.table(
    pairs.map((m) => ({
      name: m.title,
      two: m.bothMain,
      passed: m.ok,
      labels: m.labels.join("/"),
      present: m.rounds
        .map((v) => v.parts.map((t) => (t ? (t.ok ? "+" : "!") : "-")).join(""))
        .join(" "),
      gap: m.rounds.map((v) => v.distance?.toFixed(2) ?? "—").join(" "),
    })),
  );
}
