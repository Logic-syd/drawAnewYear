// Development-only. Evaluate actual identities independently of the recognition
// order. Never import these tests or annotations into the studio worker.
import assert from "node:assert/strict";
import { lab } from "../../src/core.ts";
import { contains } from "../portrait/checks.mjs";

const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const angle = ([, a, b]) => (Math.atan2(b, a) * 180) / Math.PI;
const hueGap = (a, b) => Math.abs(((angle(a) - angle(b) + 540) % 360) - 180);
const type = (g) => (g.label === "外袍" ? "外衣" : g.label);

// Model outlines may cover different fractions of a sleeve. Require a
// common core with the *smaller* outline. Empty polygons never pass.
export function commonCore(a, b) {
  let both = 0,
    na = 0,
    nb = 0;
  for (let y = 5; y < 1000; y += 10)
    for (let x = 5; x < 1000; x += 10) {
      const u = contains(a, x, y),
        v = contains(b, x, y);
      if (u) na++;
      if (v) nb++;
      if (u && v) both++;
    }
  return both / Math.max(1, Math.min(na, nb));
}

export function specified(g, ref) {
  const t = ref.targets[0];
  return (
    !g.excluded &&
    g.owner === g.wearer?.id &&
    g.wearer.kind === "女子" &&
    !g.wearer.disputed &&
    distance(g.wearer.face, ref.people[t.person].face) <= 80 &&
    t.labels.includes(g.label) &&
    t.tones.includes(g.tone) &&
    commonCore(t.polygons, g.polygons) >= 0.45
  );
}

export function sameDress(results) {
  if (results.length < 2 || results.some((t) => !t?.garment || !t.color))
    return { stable: false, reason: "缺少首选" };
  const kinds = new Set(results.map((t) => type(t.garment)));
  let face = 0,
    core = 1,
    hue = 0,
    delta = 0;
  for (const [j, p] of results.entries())
    for (const q of results.slice(j + 1)) {
      const a = p.garment,
        b = q.garment;
      face = Math.max(face, distance(a.wearer.face, b.wearer.face));
      core = Math.min(core, commonCore(a.polygons, b.polygons));
      const u = lab(p.color),
        v = lab(q.color);
      hue = Math.max(hue, hueGap(u, v));
      delta = Math.max(delta, distance(u, v));
    }
  return {
    stable:
      kinds.size === 1 &&
      face <= 80 &&
      core >= 0.45 &&
      hue <= 30 &&
      delta <= 0.1,
    labels: [...kinds],
    face,
    core,
    hue,
    delta,
  };
}

export function stability(rounds) {
  assert(rounds.length >= 2);
  const ids = rounds[0].map((t) => t.id);
  const keys = new Set(ids);
  assert.equal(keys.size, ids.length);
  for (const rows of rounds) {
    assert.equal(rows.length, ids.length);
    assert.deepEqual(new Set(rows.map((r) => r.id)), keys);
  }
  const lookup = rounds.map((rows) => new Map(rows.map((t) => [t.id, t])));
  const keep = [],
    skip = [],
    changed = [];
  for (const id of ids) {
    const decisions = lookup.map((m) => m.get(id).keep);
    assert(decisions.every((b) => typeof b === "boolean"));
    if (decisions.every(Boolean)) keep.push(id);
    else if (decisions.some(Boolean)) changed.push(id);
    else skip.push(id);
  }
  return { keep, skip, changed, consistent: keep.length + skip.length };
}
