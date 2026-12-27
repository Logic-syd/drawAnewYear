// Coarse hand-marked locations are regression sentinels. They do not generate
// questions and cannot replace a visual review of a new source or prompt.
import { lab } from "../../src/core.ts";
import { contains } from "../portrait/checks.mjs";
import { measure, screens, ringMargin } from "../framing/metrics.mjs";
import { fixture, mode, metadata } from "./ten.mjs";
const ref = fixture("regions").items;
const parts = fixture("parts").items;
const { images } = metadata();
export function matchLocation(id, face, label, color, normalized) {
  const person = ref[id];
  if (!person) return null;
  const [x, y] = person.face.map((v, i) => (1000 * v) / person.size[i]);
  if (Math.hypot(x - face[0], y - face[1]) > 80) return null;
  const [, a, b] = lab(color);
  const h = (360 + (Math.atan2(b, a) * 180) / Math.PI) % 360;
  if (Math.hypot(a, b) < 0.02) return null;
  const point = normalized.map((v, i) => (v * person.size[i]) / 1000);
  const piece = person.pieces.find(
    ({ name, labels, hue: [lo, hi], shapes }) => {
      if (!(hi < lo ? h >= lo || h <= hi : h >= lo && h <= hi)) return false;
      // The original reference can contain disconnected parts. A
      // sleeve requires one of the marked sleeves, never the skirt.
      const mapping = parts[id]?.[name];
      if (mapping && Object.hasOwn(mapping, label))
        return contains(
          mapping[label].map((i) => shapes[i]),
          ...point,
        );
      return labels.includes(label) && contains(shapes, ...point);
    },
  );
  return piece?.name ?? null;
}
export function grade(n, row) {
  const { id, p } = row;
  if (!p)
    return {
      id,
      status: ref[id] ? "miss" : "skip",
      reason: row.reason || row.state,
    };
  const { size } = images.find((t) => t.mode === mode(n) && t.id === id);
  const {
    garment: g,
    frame: { focus, prompt },
    color,
    sample,
  } = p;
  const coordinate = sample.map((v, i) => (1000 * (v + 0.5)) / size[i]);
  const name = matchLocation(id, g.wearer.face, g.label, color, coordinate);
  const visible = measure(size, focus, g.polygons, g.wearer.face);
  const margin = Math.min(
    ...screens.map((screen) => ringMargin(size, focus, sample, screen)),
  );
  const status = name && visible.pass && margin >= 10 ? "hit" : "wrong";
  return {
    id,
    status,
    name,
    color,
    prompt,
    coordinate,
    margin,
    phone: visible.pass,
    steps: row.steps,
    score: row.score,
    early: row.early,
  };
}
