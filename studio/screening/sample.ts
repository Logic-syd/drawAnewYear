// For a strongly shaded garment, look for a real midtone in a clear place.
// Keep the original framing and question. A dark blot can be very uniform,
// so first require the colour to represent the *whole* garment.
import { pigments } from "../../src/core.ts";
import { hex } from "../analyze.ts";
import { phoneBox } from "../autoFrame.ts";
import { priority } from "../curate.ts";
import { dyeRecipe } from "../dyeRecipe.ts";
import { risks } from "../fabric/select.ts";
import { examine, painting, round, type Textile } from "../fabric/texture.ts";
import { midtone, sameHue, type Folds } from "./folds.ts";
import type { Preference } from "./placement.ts";

function disk(radius: number) {
  const offsets: number[][] = [];
  for (let i = 0; i < 6; i++)
    for (let j = 0, n = 4 + 6 * i; j < n; j++) {
      const theta = ((j + 0.37 * i) * 2 * Math.PI) / n;
      const r = ((i + 0.62) * radius) / 6;
      offsets.push([
        Math.round(r * Math.cos(theta)),
        Math.round(r * Math.sin(theta)),
      ]);
    }
  return offsets;
}

// The first proposal can be correct at the centre but too close to a seam.
// Search only the same dye on the same garment. Candidate points are
// ranked before solving; every replacement gets the regular fabric checks.
export function clearerSample(
  art: ReturnType<typeof painting>,
  p: Textile,
  dye?: { light: number; toneA: number; toneB: number },
  prefer?: Preference,
) {
  const { garment: g, frame: f, fabric: initial, cloth } = p;
  if (
    !g?.owner ||
    !f?.file ||
    f.small ||
    !initial ||
    !cloth ||
    initial.overlap > 0.04 ||
    initial.reasons.length > 1 ||
    (!prefer &&
      initial.reasons.length &&
      initial.core >= 0.55 &&
      initial.ring >= 0.43 &&
      initial.interior >= 0.68) ||
    (!prefer &&
      !dye &&
      initial.core >= 0.55 &&
      initial.ring >= 0.55 &&
      initial.interior >= 0.75)
  )
    return;
  const { src, people, value } = art,
    { width: W, height: H } = src;
  const mask = painting(src, { regions: [g], people: [] }).people;
  const [left, top, w, h] = f.focus;
  const scale = Math.min(phoneBox.width / w, phoneBox.height / h);
  const ring = disk(7 / scale);
  const core = disk(Math.max(1.7, Math.min(W, H) / 84));
  const owner = g.owner;
  function supportAt(i: number, [u, v, t]: number[], offsets: number[][]) {
    let support = 0,
      area = 0;
    for (const [dx, dy] of offsets) {
      const j = i + dx + dy * W;
      if (mask[j] !== owner || people[j] !== owner) continue;
      area++;
      const [q, r, s] = value(j);
      const d = (0.84 * (q - u)) ** 2 + (r - v) ** 2 + (s - t) ** 2;
      support += 1 / (1 + (d / 0.064 ** 2) ** 2);
    }
    return { dye: support / offsets.length, area: area / offsets.length };
  }
  const [l, a, b] = dye
    ? [dye.light, dye.toneA, dye.toneB]
    : value(p.sample[0] + W * p.sample[1]);
  // Use the same representative neighbourhood both before and after
  // examine(), which may move a trial to another nearby pixel.
  const allowed = ([u, v, t]: number[]) => {
    const gap = Math.hypot(u - l, v - a, t - b);
    if (gap > 0.045 || Math.hypot(v - a, t - b) > 0.02) return;
    if (dye && (u < 0.34 || (u < 0.405 && Math.hypot(v, t) < 0.04))) return;
    return gap;
  };
  const step = prefer ? 1 : Math.max(1, Math.floor(Math.sqrt((w * h) / 45000)));
  // For a location preference the good alternatives may be rare. Avoid
  // filling the shortlist with unsolvable pixels from a single colour.
  let cutoff = -Infinity;
  const playable = new Map<string, boolean>();
  const candidates: {
    x: number;
    y: number;
    quality: number;
    margin: number;
  }[] = [];
  for (let y = top; y < top + h; y += step)
    for (let x = left; x < left + w; x += step) {
      const i = x + y * W;
      if (mask[i] !== g.owner || people[i] !== g.owner) continue;
      const margin =
        Math.min(
          x + 0.5 - left,
          y + 0.5 - top,
          left + w - x - 0.5,
          top + h - y - 0.5,
        ) * scale;
      if (margin < 10) continue;
      const color = value(i);
      const bonus = prefer ? prefer(x, y, color) : 0;
      if (bonus === undefined) continue;
      const gap = allowed(color);
      if (gap === undefined) continue;
      const bias = bonus - 3 * gap;
      // Area and dye support are each bounded by one.
      if (bias + 1.2 <= cutoff) continue;
      const wide = supportAt(i, color, ring);
      if (wide.area < 0.68 || wide.dye < 0.43) continue;
      const quality = wide.dye + 0.2 * wide.area + bias;
      if (prefer) {
        if (quality <= cutoff || supportAt(i, color, core).dye < 0.55) continue;
        const key = hex(src.data, 4 * i);
        if (!playable.has(key)) playable.set(key, !!dyeRecipe(key));
        if (!playable.get(key)) continue;
      }
      candidates.push({ x, y, quality, margin });
      if (prefer && candidates.length === 64) {
        candidates.sort((a, b) => b.quality - a.quality);
        candidates.length = 32;
        cutoff = candidates[31].quality;
      }
    }
  let tested = 0;
  for (const { x, y, margin } of candidates
    .sort((a, b) => b.quality - a.quality)
    .slice(0, 128)) {
    const color = hex(src.data, 4 * (x + y * W));
    const solution = dyeRecipe(color);
    if (!solution) continue;
    if (++tested > (prefer ? 12 : 6)) break;
    const candidate = examine(art, {
      ...p,
      color,
      sample: [x, y],
      mixed: solution.color,
      score: solution.score,
      recipe: solution.steps.map((j) => pigments[j]),
      frame: {
        ...f,
        margin: Math.round(margin * 100) / 100,
        localSample: [x - left, y - top],
      },
    });
    const fabric = candidate.fabric;
    if (!fabric || fabric.support < 0.9 * initial.support) continue;
    if (prefer) {
      // Only accept the exact spot whose marker position we compared.
      if (candidate.sample[0] !== x || candidate.sample[1] !== y) continue;
    } else if (dye) {
      if (
        allowed(value(candidate.sample[0] + W * candidate.sample[1])) ===
          undefined ||
        fabric.ring < initial.ring - 0.025 ||
        fabric.core < initial.core - 0.018
      )
        continue;
    } else if (!initial.reasons.length && fabric.ring < initial.ring + 0.05)
      continue;
    fabric.reasons = risks(candidate);
    if (fabric.reasons.some((r) => !prefer || !initial.reasons.includes(r)))
      continue;
    fabric.original = { sample: [p.sample[0], p.sample[1]], color: p.color };
    candidate.cloth = { ...cloth, patch: fabric.core, breadth: fabric.ring };
    fabric.rank = candidate.cloth.rank = priority(candidate);
    return candidate;
  }
}

export function foldedSample(
  art: ReturnType<typeof painting>,
  initial: Textile,
  folds: Folds,
  prefer?: Preference,
  // A verified web recipe pins this recheck to the proposed pixel. It
  // must still pass every hue, coverage, ownership and margin check.
  pinned?: NonNullable<ReturnType<typeof dyeRecipe>>,
): Textile | undefined {
  const { garment: g, frame: f, cloth } = initial;
  if (!g || !g.owner || !f?.file || f.small || !cloth) return;
  const { src, people, value } = art;
  const { width: W, height: H } = src;
  const mask = painting(src, { regions: [g], people: [] }).people;
  const owner = g.owner;
  const [left, top, w, h] = f.focus;
  const zoom = Math.min(phoneBox.width / w, phoneBox.height / h);
  const narrow = disk(Math.max(1.7, Math.min(W, H) / 84)),
    wide = disk(7 / zoom);
  const angle = (folds.hue * Math.PI) / 180;
  const a = folds.chroma * Math.cos(angle),
    b = folds.chroma * Math.sin(angle);

  // The centre must match the sampled colour even before shading is
  // considered. In the larger phone circle measure both literal similarity
  // and how much is the same dye in light/shade. Neutral highlights are
  // never counted as dye, and another person's clothing cannot contribute.
  function probe(x: number, y: number, v: number[], steps: number[][]) {
    let dye = 0,
      hue = 0,
      area = 0,
      other = 0;
    for (const [dx, dy] of steps) {
      const u = x + dx,
        t = y + dy;
      if (u < 0 || u >= W || t < 0 || t >= H) continue;
      const i = u + t * W;
      if (people[i] && people[i] !== owner) {
        other++;
        continue;
      }
      if (!mask[i]) continue;
      area++;
      const s = value(i);
      const gap =
        (0.84 * (s[0] - v[0])) ** 2 + (s[1] - v[1]) ** 2 + (s[2] - v[2]) ** 2;
      dye += 1 / (1 + (gap / 0.064 ** 2) ** 2);
      if (
        Math.abs(s[0] - v[0]) < 0.21 &&
        Math.hypot(s[1], s[2]) >= 0.025 &&
        sameHue(s, folds.hue)
      )
        hue++;
    }
    const n = steps.length;
    return { dye: dye / n, hue: hue / n, area: area / n, other: other / n };
  }

  type Solution = NonNullable<ReturnType<typeof dyeRecipe>>;
  type Probe = ReturnType<typeof probe>;
  type Pick = {
    x: number;
    y: number;
    color: string;
    recipe: Solution;
    core: Probe;
    ring: Probe;
    margin: number;
    quality: number;
    fit: number;
  };
  let best: Pick | undefined;
  const recipes = new Map<string, Solution | undefined>();
  const [x0, y0] = pinned ? initial.sample : [left, top];
  for (let y = y0; y < (pinned ? y0 + 1 : top + h); y++)
    for (let x = x0; x < (pinned ? x0 + 1 : left + w); x++) {
      const i = x + y * W;
      if (!mask[i] || people[i] !== g.owner) continue;
      const v = value(i);
      if (!midtone(v, folds)) continue;
      const bonus = prefer ? prefer(x, y, v) : 0;
      if (bonus === undefined) continue;
      const margin =
        Math.min(
          x + 0.5 - left,
          y + 0.5 - top,
          left + w - x - 0.5,
          top + h - y - 0.5,
        ) * zoom;
      if (margin < 10) continue;
      const distance = Math.hypot(
        0.25 * (v[0] - folds.light),
        v[1] - a,
        v[2] - b,
      );
      const fit = 1 / (1 + (distance / 0.025) ** 2);
      if (best && 0.45 * fit + 0.55 + bonus <= best.quality) continue;
      const color = hex(src.data, 4 * i);
      if (!recipes.has(color)) recipes.set(color, pinned ?? dyeRecipe(color));
      const recipe = recipes.get(color);
      if (!recipe) continue;
      const core = probe(x, y, v, narrow);
      if (core.dye < 0.55 || core.hue < 0.7 || core.other > 0.04) continue;
      const ring = probe(x, y, v, wide);
      if (
        ring.hue < 0.55 ||
        ring.dye < 0.32 ||
        ring.area < 0.68 ||
        ring.other > 0.04
      )
        continue;
      const quality =
        0.45 * fit + 0.25 * core.dye + 0.2 * ring.hue + 0.1 * ring.dye + bonus;
      if (!best || best.quality < quality)
        best = { x, y, color, recipe, core, ring, quality, margin, fit };
    }
  if (!best) return;
  const { x, y, color, recipe, core, ring, margin, fit } = best;
  // Record both comparisons. This path uses support from repeated hues,
  // not the old single flat dye estimate. No new pixel is synthesized.
  const background = folds.background,
    support = folds.base;
  const [, u, v] = value(x + y * W);
  const separation = round(
    Math.hypot(
      u - art.sky.reduce((n, p) => n + p.v[1], 0) / (art.sky.length || 1),
      v - art.sky.reduce((n, p) => n + p.v[2], 0) / (art.sky.length || 1),
    ),
  );
  const fabric = {
    method: "folds",
    ground: background,
    support,
    field: round(folds.local * support),
    core: round(core.dye),
    ring: round(ring.hue),
    interior: round(ring.area),
    overlap: round(Math.max(core.other, ring.other)),
    uniformity: folds.local,
    hueCore: round(core.hue),
    exactRing: round(ring.dye),
    reasons: [] as string[],
    rank: 0,
  };
  const swatch: Textile = {
    ...initial,
    sample: [x, y],
    color,
    recipe: recipe.steps.map((i) => pigments[i]),
    mixed: recipe.color,
    score: recipe.score,
    frame: {
      ...f,
      margin: Math.round(margin * 100) / 100,
      localSample: [x - left, y - top],
    },
    cloth: {
      ...cloth,
      separation,
      coverage: support,
      patch: round(core.dye),
      affinity: round(fit),
      breadth: round(ring.hue),
      contrast: round(support / (0.06 + support + 3 * background)),
    },
    fabric,
  };
  fabric.rank = swatch.cloth!.rank = priority(swatch);
  fabric.reasons = risks(swatch);
  return swatch;
}
