import { contains } from "../portrait/checks.mjs";

// A low IoU can be meaningful for an occluded garment. Check independent
// visible points too. Never search the reference to move a point or change
// the underlying match. These diagnostics do not relax any acceptance rule.
export function fabricPoints(row, i) {
  const match = row.targets[i],
    garment = row.regions[match.index],
    truth = row.ref.targets[i];
  if (
    !row.roles.targets[i] ||
    match.layer === false ||
    !garment?.anchors?.length
  )
    return { first: false, any: false };
  const hits = garment.anchors.map(
    (p) => contains(garment.polygons, ...p) && contains(truth.polygons, ...p),
  );
  return { first: hits[0], any: hits.some(Boolean) };
}
export function otherWearer(row, candidate) {
  const p = candidate.sample.map((v, i) => (1000 * (v + 0.5)) / row.size[i]);
  return row.regions.some(
    (g) => g.owner !== candidate.garment.owner && contains(g.polygons, ...p),
  );
}
export function additionalEvidence(pairs) {
  const evidence = pairs.flatMap(([l, r]) =>
    l.targets.map((t, i) => ({
      id: l.id,
      piece: t.piece,
      left: fabricPoints(l, i),
      right: fabricPoints(r, i),
    })),
  );
  const count = (key) => ({
    first: evidence.filter((t) => t.left[key]).length,
    second: evidence.filter((t) => t.right[key]).length,
    count: evidence.filter((t) => t.left[key] && t.right[key]).length,
    total: evidence.length,
  });
  const control = (rows) => {
    const candidates = rows.flatMap((row) =>
      row.items
        .filter((p) => p.usable)
        .map((p) => ({
          id: row.id,
          sample: p.sample,
          conflict: otherWearer(row, p),
        })),
    );
    return {
      total: candidates.length,
      conflicts: candidates.filter((p) => p.conflict),
      duplicateCues: rows
        .filter(
          (r) => new Set(r.people.map((p) => p.cue)).size !== r.people.length,
        )
        .map((r) => r.id),
    };
  };
  return {
    firstPoint: count("first"),
    anyPoint: count("any"),
    missing: evidence.filter((t) => !t.left.first || !t.right.first),
    runs: [0, 1].map((i) => control(pairs.map((p) => p[i]))),
  };
}
