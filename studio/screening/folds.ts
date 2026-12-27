// An outline may contain several separate pieces of one shaded garment.
// Count repeated hue only inside this outline, never across people or clothes.
// These are the colour-family directions used by the clothing sampler.
import { round } from "../fabric/texture.ts";
import type { painting } from "../fabric/texture.ts";

const axes: Record<string, number[]> = {
  红: [19],
  粉: [6, 31],
  橙: [51],
  黄: [82],
  棕: [58],
  绿: [130],
  青: [152, 199],
  蓝: [245],
  紫: [309],
};
const bearing = ([, a, b]: number[]) => (Math.atan2(b, a) * 180) / Math.PI;
const turn = (angle: number, ref: number) => ((angle - ref + 540) % 360) - 180;
const bySize = (a: number, b: number) => a - b;
const quantile = (a: number[], p: number) => a[Math.floor(a.length * p)];

export type Folds = {
  hue: number;
  light: number;
  chroma: number;
  span: number;
  base: number;
  agreement: number;
  zones: number;
  local: number;
  background: number;
  review?: "shade" | "paper";
};

// Keep identify-the-dye and sample-the-dye separate. Folds can be pale or
// quite dark. The final pixel has to be in the middle of those shades.
export function sameHue(v: number[], hue: number) {
  return Math.abs(turn(bearing(v), hue)) <= 25;
}
export function midtone(v: number[], m: Folds) {
  const [l, a, b] = v,
    c = Math.hypot(a, b);
  return (
    l >= 0.405 &&
    Math.abs(l - m.light) <= 0.1 &&
    c >= Math.max(0.035, 0.8 * m.chroma) &&
    Math.abs(c - m.chroma) <= 0.035 &&
    Math.abs(turn(bearing(v), m.hue)) <= 18
  );
}

export function foldedDye(
  art: ReturnType<typeof painting>,
  ids: number[],
  size: number,
  tone: string | undefined,
  view: { wide: number; high: number },
  review?: Folds["review"],
  linkedSleeves = false,
): Folds | undefined {
  const family =
    tone && Object.prototype.hasOwnProperty.call(axes, tone) && axes[tone];
  if (!family) return;
  const { width: w, height: h } = art.src;
  const colors: number[] = [];
  let x0 = w,
    y0 = h,
    x1 = 0,
    y1 = 0,
    coloured = 0;
  for (const i of ids) {
    const x = i % w,
      y = (i - x) / w;
    x0 = Math.min(x, x0);
    x1 = Math.max(x, x1);
    y0 = Math.min(y, y0);
    y1 = Math.max(y, y1);
    const v = art.value(i);
    // White paper, pale highlights and ink cannot vote for or against
    // a hue. They still count against how much fabric one can see.
    if (
      v[0] < 0.34 ||
      v[0] > 0.91 ||
      Math.hypot(v[1], v[2]) < (review ? 0.025 : 0.035)
    )
      continue;
    coloured++;
    if (family.some((a) => Math.abs(turn(bearing(v), a)) <= (review ? 38 : 33)))
      colors.push(i);
  }
  if (!colors.length) return;
  // Unwrap around the predicted family before taking the median (reds
  // span both sides of zero). The prediction alone never proves a colour.
  const hue =
    family[0] +
    quantile(
      colors.map((i) => turn(bearing(art.value(i)), family[0])).sort(bySize),
      0.5,
    );
  let votes = colors.filter((i) => sameHue(art.value(i), hue));
  // An olive or muted blue can straddle the nominal family boundary.
  // Only for two independently anchored sleeves, recenter the vote on
  // the measured dye. Count a narrower cone, as for the final pixel.
  if (linkedSleeves && review === "paper" && votes.length <= size / 2) {
    votes = ids.filter((i) => {
      const v = art.value(i);
      return (
        v[0] >= 0.34 &&
        v[0] <= 0.91 &&
        Math.hypot(v[1], v[2]) >= 0.025 &&
        Math.abs(turn(bearing(v), hue)) <= 18
      );
    });
  }
  // In the paper check even the shaded half has to cover most of the
  // outline, including the neutral areas missing from "coloured".
  if (
    review === "paper"
      ? votes.length <= 0.5 * size
      : votes.length < 0.25 * size || votes.length < 0.6 * coloured
  )
    return;
  const values = votes.map((i) => art.value(i));
  const levels = values.map((v) => v[0]).sort(bySize);
  const light = quantile(levels, 0.5);
  const chroma = quantile(
    values.map((v) => Math.hypot(v[1], v[2])).sort(bySize),
    0.5,
  );
  const span = quantile(levels, 0.85) - quantile(levels, 0.15);
  if (review === "paper" && (span < 0.15 || chroma < 0.045)) return;
  if (review) {
    // Shadows reduce chroma. The low-chroma votes must be corroborated
    // by a substantial amount of clearly coloured fabric in the SAME hue.
    // A black robe with a few bright motifs cannot supply that evidence.
    const strong = values.filter(([, a, b]) => Math.hypot(a, b) >= 0.04).length;
    // A broad chromatic family is still recognisable if shading
    // moves a few pixels below the strong-colour cut. Require visible
    // dye across the garment and across the full lightness range.
    const shadedFamily =
      review === "shade" &&
      span >= 0.2 &&
      votes.length >= size / 3 &&
      votes.length >= 0.7 * coloured &&
      strong >= size * 0.1 &&
      strong >= votes.length * 0.3;
    if (
      light < 0.37 ||
      chroma < 0.035 ||
      (!shadedFamily && strong < size * 0.12) ||
      votes.length < size * 0.3 ||
      (span < 0.14 && strong < 0.25 * size)
    )
      return;
  } else if (light < 0.405 || chroma < 0.04) return;

  // Separate folded fabric from a single coloured patch or a spray of
  // tiny stitches. Require evidence in separated zones and at phone size.
  const inside = new Uint8Array(w * h);
  const area = new Uint32Array(12),
    hits = new Uint32Array(12);
  const zone = (i: number) =>
    Math.floor((3 * ((i % w) - x0)) / (x1 - x0 + 1)) +
    3 * Math.floor((4 * (Math.floor(i / w) - y0)) / (y1 - y0 + 1));
  for (const i of ids) area[zone(i)]++;
  for (const i of votes) {
    inside[i] = 1;
    hits[zone(i)]++;
  }
  let zones = 0;
  const rows = new Set<number>(),
    cols = new Set<number>();
  for (let i = 0; i < area.length; i++) {
    if (area[i] < 0.025 * size || hits[i] < 0.2 * area[i]) continue;
    zones++;
    rows.add(Math.floor(i / 3));
    cols.add(i % 3);
  }
  if (zones < 5 || rows.size < 3 || cols.size < 2) return;
  // Shading lets us recognise a dye across thin folds. For little or no
  // shading use the ordinary larger patches, counted across all the panels.
  const shaded = span >= 0.16 || (!!review && span >= 0.14);
  const step = shaded ? 1.75 : 3.5;
  const dx = Math.max(1, Math.round((w * step) / view.wide)),
    dy = Math.max(1, Math.round((h * step) / view.high));
  let local = 0;
  for (const i of votes) {
    const x = i % w,
      y = (i - x) / w;
    if (x < dx || x + dx >= w || y < dy || y + dy >= h) continue;
    let count = 0;
    for (let r = i - dy * w; r <= i + dy * w; r += dy * w)
      for (let j = r - dx; j <= r + dx; j += dx) count += inside[j];
    if (count >= (shaded ? 5 : 7)) local++;
  }
  if (local < 0.45 * votes.length) return;
  const angle = (hue * Math.PI) / 180,
    a = chroma * Math.cos(angle),
    b = chroma * Math.sin(angle);
  // A warm silk ground can have almost the same hue as an olive sleeve.
  // Once broad, shaded panels are established, compare their midtone
  // with the paper at normal lightness contrast as a second check.
  const ground = (weight: number) =>
    art.sky.filter(
      ({ v: [l, u, v] }) =>
        Math.hypot(weight * (l - light), u - a, v - b) < 0.05,
    ).length / (art.sky.length || 1);
  const broad = ground(0.25);
  // Do not rescue a whole painting with the same cast. Contrast in
  // brightness alone would admit brown embroidery on brown paper.
  if (review === "paper" && broad >= 0.5) return;
  const background = review === "paper" ? ground(0.5) : broad;
  return {
    ...(review ? { review } : {}),
    hue: round(hue),
    light: round(light),
    chroma: round(chroma),
    span: round(span),
    base: round(votes.length / size),
    agreement: round(votes.length / coloured),
    zones,
    local: round(local / votes.length),
    background: round(background),
  };
}
