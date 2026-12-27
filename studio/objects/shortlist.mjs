// No caption, identifier, previous answers, or detected person is a feature.
export function rank(s) {
  if (
    !s ||
    s.identity !== 2 ||
    s.size < 2 ||
    !s.tone ||
    !s.clear ||
    s.kind === "其他摆设" ||
    s.kind === "无"
  )
    return 0;
  return 3 * s.size + 2 * s.tone + s.clear;
}

export function score(row) {
  const first = rank(row.screen),
    second = rank(row.structure);
  if (!first || !second) return 0;
  return (
    (first + 2 * second) / 3 - (row.screen.kind === row.structure.kind ? 0 : 1)
  );
}
export function shortlist(rows, count) {
  if (!Number.isInteger(count) || count < 1) throw Error("请填写要分析的幅数");
  const pool = rows.filter((r) => score(r) > 0);
  const chosen = [];
  const seen = new Map();
  // When the evidence is close prefer a different kind of furniture.
  const value = (r) => score(r) - (seen.get(r.structure.kind) || 0) * 0.75;
  while (pool.length && chosen.length < count) {
    pool.sort((a, b) => value(b) - value(a) || a.sha.localeCompare(b.sha));
    const next = pool.shift();
    chosen.push(next);
    const kind = next.structure.kind;
    seen.set(kind, (seen.get(kind) || 0) + 1);
  }
  return chosen;
}
