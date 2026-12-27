import type { Garment } from "./garmentDyes.ts";
import { frame, prominent, type Visibility } from "./visibility.ts";
import { eligible, lab, pigments, strokeWindow } from "../src/core.ts";

export type Swatch = {
  color: string;
  sample: number[];
  recipe: string[];
  mixed: string;
  score: number;
  passed: boolean;
  opening?: boolean;
  focus?: number[];
  visibility?: Visibility;
  garment?: Garment & { index: number; pixels: number; viewPixels: number };
  subject?: { location: string; title: string | null };
};

// OKLab units, with L in [0,1]. These are editorial defaults, not game scoring.
export const limits = {
  distance: 0.1,
  neighborDistance: 0.14,
  overlap: 0.75,
  neighborOverlap: 0.6,
  mutedChroma: 0.043,
};
function shares(recipe: string[]) {
  return pigments.map(
    (name) => recipe.filter((p) => p === name).length / recipe.length,
  );
}
function common(a: number[], b: number[]) {
  return a.reduce((sum, n, i) => sum + Math.min(n, b[i]), 0);
}
export function recipeOverlap(a: string[], b: string[]) {
  return common(shares(a), shares(b));
}

type Entry = Swatch & { folder: string; source: string };
function describe<T extends Entry>(p: T) {
  const [l, a, b] = lab(p.color);
  const c = Math.hypot(a, b);
  return {
    p,
    l,
    a,
    b,
    c,
    muted: c < limits.mutedChroma,
    weights: shares(p.recipe),
  };
}
type Tone = ReturnType<typeof describe>;

function rank(o: Tone, chosen: Tone[]) {
  // A muted color can help a small batch. Don't fill a full palette with grays.
  if (o.muted && (chosen.length >= 4 || chosen.some((x) => x.muted)))
    return -Infinity;
  let gap = 1,
    overlap = 0,
    minGap = 1,
    maxOverlap = 0;
  for (const x of chosen) {
    if (x.p.folder === o.p.folder) return -Infinity;
    gap = Math.hypot(o.l - x.l, o.a - x.a, o.b - x.b);
    overlap = common(o.weights, x.weights);
    const sameHue =
      !o.muted &&
      !x.muted &&
      o.a * x.a + o.b * x.b > Math.cos(Math.PI / 6) * o.c * x.c;
    if (
      gap < limits.distance ||
      overlap > limits.overlap ||
      (sameHue && Math.abs(o.l - x.l) < 0.2)
    )
      return -Infinity;
    if (
      x === chosen[chosen.length - 1] &&
      (sameHue ||
        gap < limits.neighborDistance ||
        overlap > limits.neighborOverlap)
    )
      return -Infinity;
    minGap = Math.min(gap, minGap);
    maxOverlap = Math.max(overlap, maxOverlap);
  }
  // Prefer vivid, different, achievable colors. Cap the distance reward so
  // a black/white extreme doesn't always beat an accent from an ornament.
  const quality =
    1.4 * o.c + 0.025 * (o.p.score - 99) - 0.005 * o.p.recipe.length;
  return (
    quality +
    Math.min(0.25, minGap) +
    0.35 * Math.min(0.28, gap) -
    0.11 * maxOverlap -
    0.13 * overlap
  );
}

export function planPalette<T extends Entry>(entries: T[]): T[] {
  const options = entries
    .filter(
      (p) =>
        p.subject?.title !== null &&
        !p.garment?.excluded &&
        p.passed &&
        eligible(p.score) &&
        p.recipe.length &&
        p.recipe.every((name) => pigments.includes(name)),
    )
    .map((p) => describe(p))
    .sort((x, y) => {
      const a = x.p.source + x.p.color + x.p.folder,
        b = y.p.source + y.p.color + y.p.folder;
      return a < b ? -1 : a > b ? 1 : 0;
    });
  const result: typeof options = [];
  while (result.length < options.length) {
    let best = -Infinity,
      next: (typeof options)[number] | undefined;
    for (const o of options) {
      const value = !result.length && o.p.opening ? Infinity : rank(o, result);
      if (value > best) {
        best = value;
        next = o;
      }
    }
    if (!next) break;
    result.push(next);
  }
  return result.map((o) => o.p);
}

// Dye cards have one independent selection per painting. Color similarity
// affects ordering only. Mask shortlists still use the legacy planPalette.
// Use garment coverage directly in AI mode. A near-color component can be
// tiny in brocade, or extend into a backdrop with the same hue.
export function dyePriority(p: Swatch) {
  if (p.garment) {
    const { pixels, index, wearer, tone, label, sharedTone } = p.garment;
    // For similarly visible items use a unique hue to make a question
    // easier to identify. Do not let a small sash replace the main garment.
    // An outer layer across the torso is usually easier to point out
    // than a similarly sized piece behind it. The model enumerates people
    // in blocks, so a garment on person two may be fourth or later.
    // Cap the order bonus in the person-aware mode; preserve legacy ranking.
    const over =
      p.garment.layer === "外罩" && ["马甲", "外衣", "外袍"].includes(label);
    const position = wearer ? Math.min(2, index) : index;
    const distinct = !wearer
      ? 1
      : (sharedTone ? 0.7 : 1) *
        (["黑", "白", "灰"].includes(tone ?? "") ? 0.65 : 1) *
        (["披帛", "衣袖"].includes(label) ? 0.65 : 1) *
        (over ? 1.25 : 1);
    // Model areas are approximate. For similarly sized pieces prefer the
    // more distinctive dye, without disqualifying muted/shaded garments.
    const [, a, b] = lab(p.color);
    return (
      (distinct *
        Math.sqrt(pixels) *
        (1 + Math.min(0.1, Math.hypot(a, b)) * 7)) /
      (1 + position * 0.05)
    );
  }
  const v = p.visibility;
  if (!v || v.background) return -Infinity;
  const [, a, b] = lab(p.color);
  return (
    (prominent(v) ? 100 : 0) +
    Math.min(v.areaPercent, 10) +
    Math.min(v.contrast, 0.18) * 50 +
    v.centerPercent * 0.035 +
    Math.min(0.14, Math.hypot(a, b)) * 24
  );
}

export function usableDye(p: Swatch) {
  return (
    p.subject?.title !== null &&
    !p.garment?.excluded &&
    (p.garment
      ? p.garment.pixels >= 2 * frame.radius ** 2
      : !!p.visibility && prominent(p.visibility)) &&
    p.passed &&
    eligible(p.score) &&
    p.recipe.length >= strokeWindow.min &&
    p.recipe.length <= strokeWindow.max &&
    p.recipe.every((name) => pigments.includes(name))
  );
}

export function planDyes<T extends Entry>(entries: T[]): T[] {
  const options = entries
    .filter(usableDye)
    .sort(
      (a, b) =>
        dyePriority(b) - dyePriority(a) ||
        a.folder.localeCompare(b.folder) ||
        a.color.localeCompare(b.color),
    );
  const pending = new Map<string, T>();
  for (const p of options) if (!pending.has(p.folder)) pending.set(p.folder, p);
  const result: T[] = [];
  while (pending.size) {
    const last = result[result.length - 1];
    const previous = last && lab(last.color);
    let next: T | undefined,
      best = -Infinity;
    for (const p of pending.values()) {
      if (!last) {
        next = p;
        break;
      }
      const gap = Math.hypot(...lab(p.color).map((v, j) => v - previous[j]));
      const overlap = recipeOverlap(p.recipe, last.recipe);
      const value =
        Math.min(gap / limits.neighborDistance, 1) -
        Math.max(0, overlap - limits.neighborOverlap);
      if (value > best) {
        best = value;
        next = p;
      }
    }
    result.push(next!);
    pending.delete(next!.folder);
  }
  return result;
}
