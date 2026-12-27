import assert from "node:assert/strict";
import { join } from "node:path";
import { read } from "../portrait/cache.mjs";
import { checkPick } from "../portrait/checks.mjs";
import { grade, linkPick } from "../understanding/score.mjs";
import { checkRoles } from "../understanding/roles.mjs";
import {
  validFocus,
  ringMargin,
  screens,
  measure,
  protectedFace,
} from "../framing/metrics.mjs";
import { mark, settings } from "./evidence.mjs";
import { fileHash, root, series, frozen } from "./capture.mjs";

const { totals, baseline, minimums: min } = settings;
export function inputs() {
  const rules = frozen("frozen"),
    selector = frozen("selector"),
    judge = frozen("judge");
  const old = join(root, "web/framing/results.json");
  assert.equal(fileHash(old), settings.framingSha256, "须先回归 0.9");
  const geometry = read(old);
  assert(geometry.passed);
  assert.equal(geometry.combined.count, baseline.combined);
  const runs = [1, 2, 3].map((n) => {
    const file = join(series(n), "candidates.json");
    const result = read(file);
    assert(
      result.selector === selector &&
        result.version === "1.0" &&
        result.run === n &&
        result.model === settings.model,
    );
    assert.equal(result.rows.length, totals.paintings);
    return { ...result, hash: fileHash(file) };
  });
  return { runs, selector, rules, judge, geometry };
}

export function inspect(src, row, p, proof) {
  const notes = checkPick(src, p, proof);
  const { garment: g, frame: f } = p;
  const person = row.people.find((q) => q.id === g.owner);
  const i = row.persons.findIndex((q) => q.correct && q.id === g.owner);
  if (
    !person ||
    person.kind !== "女子" ||
    person.disputed ||
    g.excluded ||
    g.wearer.id !== person.id ||
    (i >= 0 && ["男子", "孩童"].includes(row.roles.people[i].kind))
  )
    notes.push("角色不符合主题");
  if (
    !f ||
    f.index !== g.index ||
    f.owner !== g.owner ||
    !validFocus(row.size, f.focus)
  )
    return [...notes, "取景无效"];
  const m = measure(row.size, f.focus, g.polygons, g.wearer.face);
  if (
    !protectedFace(row.size, f.focus, g.wearer.face) ||
    m.retained < 0.99999 ||
    (p.primary && !m.pass) ||
    f.small === m.pass
  )
    notes.push("衣物或脸部取景错误");
  if (
    screens.some(
      (screen) => ringMargin(row.size, f.focus, p.sample, screen) < 10,
    )
  )
    notes.push("白圈靠边");
  if (
    f.localSample?.some((x, i) => x !== p.sample[i] - f.focus[i]) ||
    !f.localSample ||
    !!f.file !== p.usable ||
    (p.primary && !p.usable)
  )
    notes.push("取色或输出坐标不一致");
  return notes;
}
export function auditRun(run, samples, truth, proofs) {
  const old =
    run.run <= 2
      ? read(join(root, "web/framing/run-" + run.run + "/results.json")).rows
      : null;
  const rows = run.rows.map((r, i) => {
    const { id, src, size } = samples[i];
    assert.equal(id, r.id);
    assert.deepEqual(size, r.size);
    const ref = truth[id],
      evaluated = grade(ref, r);
    const roles = checkRoles(ref, evaluated, r);
    const row = { ...r, ...evaluated, ref, roles };
    assert.equal(row.regions.length, row.frames.length);
    assert(row.frames.every((f) => validFocus(size, f.focus)));
    if (old) {
      assert.deepEqual(row.people, old[i].people);
      assert.deepEqual(row.regions, old[i].regions);
      const oldPick = old[i].items.find((p) => p.primary);
      for (const field of ["sample", "color", "recipe", "garment"])
        assert.deepEqual(
          row.previous?.[field],
          oldPick?.[field],
          id + " 基线 " + field,
        );
    }
    const items = row.items.map((p) => {
      const proof = proofs.get(p.color);
      const notes = inspect(src, row, p, proof);
      const target = linkPick(ref, row, row, p, size);
      return {
        ...p,
        target,
        notes,
        earlyBest: proof?.earlyBest,
        shortestTap: proof?.tapCount,
      };
    });
    const primaries = items.filter((p) => p.primary);
    assert(primaries.length <= 1);
    const p = primaries[0];
    assert.equal(p?.garment.index, r.primary);
    const selected = mark(src, row, p);
    const prior = mark(src, row, row.previous);
    if (old)
      assert.equal(prior.first, old[i].first, id + " 旧版主衣物结果改变");
    return {
      ...row,
      items,
      prior,
      selected,
      first: selected.first,
      representative: selected.representative,
    };
  });
  const picks = rows.flatMap((r) => r.items);
  const published = picks.filter((p) => p.usable);
  const primary = published.filter((p) => p.primary);
  const safety = rows.flatMap((r) =>
    r.items
      .filter((p) => p.notes.length)
      .map((p) => ({ id: r.id, index: p.garment.index, notes: p.notes })),
  );
  const count = (fn) => rows.filter(fn).length;
  const stats = {
    people: rows.reduce((s, r) => s + r.people.length, 0),
    garments: rows.reduce((s, r) => s + r.regions.length, 0),
    primary: primary.length,
    usable: published.length,
    alternates: published.length - primary.length,
    checked: picks.length,
    unsafe: safety.length,
    first: count((r) => r.first),
    representative: count((r) => r.representative),
    priorFirst: count((r) => r.prior.first),
    priorRepresentative: count((r) => r.prior.representative),
    switched: count((r) => r.primary !== r.previous?.garment.index),
    missing: rows.filter((r) => r.primary === undefined).map((r) => r.id),
    missed: rows.filter((r) => !r.first).map((r) => r.id),
    poorColor: rows
      .filter((r) => r.first && !r.representative)
      .map((r) => r.id),
    solved: published.filter((p) => p.notes.length === 0).length,
    least: Math.min(...published.map((p) => p.recipe.length)),
    most: Math.max(...published.map((p) => p.recipe.length)),
    bestEarly: Math.max(...published.map((p) => p.earlyBest)),
    lowestScore: Math.min(...published.map((p) => p.score)),
    minMargin: Math.min(...published.map((p) => p.frame.margin)),
  };
  return { ...run, stats, safety, rows };
}
export function summarize(runs) {
  const all = runs[0].rows.map((r, i) => runs.map((run) => run.rows[i]));
  assert.equal(all.length, totals.paintings);
  assert(all.every((rs) => rs.every((r) => r.id === rs[0].id)));
  const ref = all.flatMap(([r]) => r.ref.targets);
  assert.equal(ref.length, totals.references);
  assert.equal(ref.filter((t) => t.main).length, totals.primaryPieces);
  const ids = (test) =>
    all.filter((rs) => test(rs.slice(0, 2), rs[2])).map(([r]) => r.id);
  const paired = (key) => {
    const before = (rs) => rs.every((r) => r.prior[key]);
    const now = (rs) => rs.every((r) => r[key]);
    return {
      prior: ids(before).length,
      pass: ids(now).length,
      gain: ids((rs) => !before(rs) && now(rs)),
      loss: ids((rs) => before(rs) && !now(rs)),
      failed: ids((rs) => !now(rs)),
      triple: ids((rs, r) => now(rs) && r[key]).length,
    };
  };
  const first = paired("first"),
    representative = paired("representative");
  const stats = runs.map((r) => r.stats);
  const blockers = [];
  const need = (valid, message) => {
    if (!valid) blockers.push(message);
  };
  need(
    stats.length === 3 && stats.every((s) => s.primary >= min.primaryPerRun),
    "首选不足",
  );
  need(
    stats.every(
      (s) =>
        s.unsafe === 0 &&
        s.solved === s.usable &&
        s.lowestScore >= 100 * min.recipe &&
        s.least >= 7 &&
        s.most <= 20 &&
        s.bestEarly < 99,
    ),
    "候选安全或配方未通过",
  );
  need(
    stats.slice(0, 2).every((s, i) => s.priorFirst === baseline.first[i]) &&
      first.prior === baseline.paired,
    "0.9 基准改变",
  );
  need(first.pass >= min.pairedFirst, "两轮主衣物首选不足");
  need(first.loss.length <= min.legacyFirstLosses, "原有首选退步");
  need(
    representative.pass >= min.pairedRepresentative &&
      representative.pass - representative.prior >= min.representativeGains,
    "原色代表性未通过",
  );
  need(
    stats[2].first >= min.liveFirst &&
      stats[2].representative >= min.liveRepresentative,
    "新请求回归未通过",
  );
  return { stats, first, representative, blockers };
}
