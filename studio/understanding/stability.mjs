// Treat two model runs as paired observations of each painting. Do not count
// them as new test samples or assemble an answer from whichever run did better.
import { isDeepStrictEqual as same } from "node:util";
import { additionalEvidence } from "./evidence.mjs";
import { protocol, references } from "./reference.mjs";
import { model } from "../portrait/cache.mjs";
import { group, sourceChanges } from "./audit.mjs";

// A result containing a different split or incomplete annotations can't enter
// the comparison. Recompute the aggregates in case a stale summary was used.
export function validateRound(result, repeat, cases) {
  if (
    result.repeat !== repeat ||
    result.version !== protocol.revision ||
    result.model !== model ||
    result.split !== "all" ||
    !result.full ||
    !same(
      result.rows.map((r) => r.id),
      Object.keys(cases),
    )
  )
    throw Error("需要按顺序提供两轮不同的完整验收记录");
  for (const r of result.rows) {
    if (
      !same(r.ref, cases[r.id]) ||
      r.roles.people.length !== r.ref.people.length ||
      r.roles.targets.length !== r.ref.targets.length ||
      r.targets.length !== r.ref.targets.length ||
      r.roles.full !==
        (r.strict &&
          r.roles.people.every((p) => p.correct) &&
          r.targets.every((t) => t.layer !== false)) ||
      r.roles.targets.some(
        (ok, i) =>
          ok !==
          (r.targets[i].correct && r.roles.people[r.targets[i].person].correct),
      )
    )
      throw Error("逐画参照或分数不一致 · " + r.id);
  }
  for (const key of ["development", "holdout", "all"]) {
    const rows = result.rows.filter((r) => key === "all" || r.split === key);
    if (!same(group(rows), result.groups[key]))
      throw Error(key + " 对应汇总不一致");
  }
}

export function paired(pairs) {
  const count = (rows, fn, min = null) => {
    const first = rows.filter(([a]) => fn(a)).length,
      second = rows.filter(([, b]) => fn(b)).length,
      count = rows.filter(([a, b]) => fn(a) && fn(b)).length,
      total = rows.length;
    return {
      first,
      second,
      count,
      total,
      min,
      pass: min == null || !total ? null : count / total >= min,
    };
  };
  const perItem = (source, keep = () => true) =>
    pairs.flatMap(([a, b]) => {
      const ref = source(a),
        test = source(b);
      if (ref.length !== test.length) throw Error("两次记录的参照数量不符");
      return ref.flatMap((p, i) => (keep(p, i, a) ? [[p, test[i]]] : []));
    });
  const targets = perItem((r) =>
    r.roles.targets.map((ok, i) => ({ ...r.targets[i], ok })),
  );
  return {
    full: count(pairs, (r) => r.roles.full, protocol.minPaintings),
    people: count(
      perItem(
        (r) => r.roles.people,
        (p) => p.kind !== null,
      ),
      (p) => p.correct,
      protocol.minPeople,
    ),
    dressed: count(targets, (t) => t.ok, protocol.minJoint),
    multi: count(
      pairs.filter(([r]) => r.persons.length > 1),
      (r) => r.roles.full,
    ),
    layer: count(
      targets.filter(([t]) => t.layer !== null),
      (t) => t.layer === true,
      1,
    ),
    primary: count(
      pairs.filter(([r]) => r.legacy),
      (r) => r.first,
      protocol.minSelection,
    ),
    preference: count(pairs, (r) => r.first),
    generated: count(pairs, (r) => r.items.some((p) => p.primary)),
    // Raise the IoU requirement without matching again or changing the gate.
    overlap: [0.2, 0.3, 0.4, 0.5].map((min) => ({
      threshold: min,
      ...count(targets, (t) => t.ok && t.iou >= min),
    })),
  };
}

export function stability(first, repeat) {
  const cases = JSON.parse(JSON.stringify(references()));
  validateRound(first, false, cases);
  validateRound(repeat, true, cases);
  if (!same(first.usage.all, repeat.usage.all) || same(first.rows, repeat.rows))
    throw Error("两轮采集记录不匹配或完全重复");
  const pairs = first.rows.map((r, i) => {
    const other = repeat.rows[i];
    if (r.split !== other.split || !same(r.size, other.size))
      throw Error("底图或分组不一致 · " + r.id);
    return [r, other];
  });
  const groups = {},
    blockers = [...first.blockers, ...repeat.blockers, ...sourceChanges()];
  for (const name of ["development", "holdout", "all"]) {
    const subset = pairs.filter(([r]) => name === "all" || r.split === name);
    const group = paired(subset);
    groups[name] = group;
    if (Object.values(group).some((m) => m.pass === false))
      blockers.push(name + " 两轮共同通过数不足");
  }
  const detail = pairs.map(([a, b]) => ({
    id: a.id,
    title: a.title,
    split: a.split,
    full: [a.roles.full, b.roles.full],
    issues: [a.issues, b.issues],
    first: [a.first, b.first],
    assigned: [a, b].map(
      (row) => row.items.find((p) => p.primary)?.garment.wearer.cue ?? null,
    ),
    stable: a.roles.full && b.roles.full,
  }));
  const misses = detail.filter((r) => !r.stable);
  return {
    version: protocol.revision,
    model,
    passed: first.passed && repeat.passed && !blockers.length,
    blockers,
    groups,
    misses,
    detail,
    usage: first.usage.all,
    evidence: additionalEvidence(pairs),
  };
}
