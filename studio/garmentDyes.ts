import { lab, pigments } from "../src/core.ts";
import { hex } from "./analyze.ts";
import { dyeRecipe } from "./dyeRecipe.ts";
import type { Swatch } from "./palette.ts";
import { frame } from "./visibility.ts";
import { framing } from "./wardrobe.ts";

import type { Person, Layer } from "./scene.ts";

type Point = [number, number];
export type Garment = {
  label: string;
  polygons: Point[][];
  tone?: string;
  anchors?: Point[];
  owner?: number;
  layer?: Layer;
  wearer?: Person;
  excluded?: string;
  modelLabel?: string;
  modelLayer?: Layer;
  description?: string;
  sleeves?: Point[][];
  sharedTone?: boolean;
};

// Coordinates in the response refer to the full input, including any margins.
// Fill the union in the game's framing. Fabric at any brightness contributes
// equally, even when another piece of the garment is hidden by a hand.
function footprint(src: ImageData, focus: number[], polygons: Point[][]) {
  const [x, y, w, h] = focus;
  const scale = Math.min(frame.width / w, frame.height / h);
  const W = Math.max(1, Math.round(w * scale)),
    H = Math.max(1, Math.round(h * scale));
  const mask = new Uint8Array(W * H);
  for (const polygon of polygons) {
    const points = polygon.map(([u, v]) => [
      (((u * src.width) / 1000 - x) * W) / w,
      (((v * src.height) / 1000 - y) * H) / h,
    ]);
    for (let row = 0; row < H; row++) {
      const crossings: number[] = [];
      const scan = row + 0.5;
      for (let j = 0; j < points.length; j++) {
        const [ax, ay] = points[j],
          [bx, by] = points[(j + 1) % points.length];
        if (ay > scan !== by > scan)
          crossings.push(ax + ((bx - ax) * (scan - ay)) / (by - ay));
      }
      crossings.sort((a, b) => a - b);
      for (let j = 0; j + 1 < crossings.length; j += 2) {
        const left = Math.max(0, Math.ceil(crossings[j] - 0.5));
        const right = Math.min(W, Math.ceil(crossings[j + 1] - 0.5));
        if (right > left) mask.fill(1, row * W + left, row * W + right);
      }
    }
  }
  return { mask, W, H };
}

// The tone helps locate representative cloth inside an approximate outline.
// It does not change the outline, set the answer, or test foreground contrast.
const hue: Record<string, number> = {
  红: 14,
  粉: 359,
  橙: 50,
  黄: 84,
  绿: 142,
  青: 195,
  蓝: 252,
  紫: 307,
  棕: 56,
};
function affinity(tone: string | undefined, [l, a, b]: number[]) {
  if (!tone) return 1;
  const c = Math.hypot(a, b);
  if (tone === "灰" || tone === "白" || tone === "黑") {
    const neutral = Math.max(0, 1 - c / 0.085);
    return neutral * (tone === "白" ? l : tone === "黑" ? 1 - l : 1);
  }
  const angle = (Math.atan2(b, a) * 180) / Math.PI;
  // 青 can describe a pale green textile as well as a teal one. A blue
  // edging should not be the only part of the garment eligible to sample.
  const gap = (target: number) =>
    Math.abs(((angle - target + 540) % 360) - 180);
  const difference =
    tone === "青" ? Math.min(gap(hue.青), gap(hue.绿)) : gap(hue[tone]);
  return Math.max(0, 1 - (difference / 50) ** 2) * Math.min(1, c / 0.05);
}
const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];

const distance = (v: number[], w: number[]) =>
  Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]);
const middle = (values: number[][]) =>
  [0, 1, 2].map((j) => median(values.map((v) => v[j])));

// The first model point indicates the main fabric. Trust its neighborhood
// only if the same shade also occurs across the garment. Dark folds remain
// available even if there is no playable recipe for the main fabric.
function representative(values: number[][], nearby: number[][]) {
  const center = middle(values);
  if (nearby.length < 5) return center;
  const local = middle(nearby);
  const support =
    values.filter((v) => distance(v, local) < 0.065).length / values.length;
  if (support < 0.15 || distance(center, local) < 0.025) return center;
  return center.map((v, j) => v * 0.35 + local[j] * 0.65);
}

// Rank locations by the cloth visible through a phone-sized marker. This
// influences only the sample, never the area of a patterned or shaded garment.
const marker: Point[] = [];
for (let y = -frame.radius; y <= frame.radius; y += 2) {
  for (let x = -frame.radius; x <= frame.radius; x += 2) {
    if (x * x + y * y <= frame.radius ** 2) marker.push([x, y]);
  }
}
function patchSupport(toneMap: Uint8Array, W: number, i: number) {
  const x = i % W;
  let hit = 0;
  for (const [a, b] of marker) {
    if (x + a >= 0 && x + a < W && toneMap[i + b * W + a]) hit++;
  }
  return hit / marker.length;
}
function onFabric(polygons: Point[][], x: number, y: number) {
  return polygons.some((poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [u, v] = poly[i],
        [a, b] = poly[j];
      if (v > y !== b > y && x < u + ((a - u) * (y - v)) / (b - v))
        inside = !inside;
    }
    return inside;
  });
}

// Two people may wear nearly indistinguishable fabrics that the model
// describes with different words (e.g. 青 and 蓝). Use the actual dye points
// as an extra cue. Hue is unreliable close to the neutral axis.
export function similarFabric(a: string, b: string) {
  const [l, u, v] = lab(a),
    [k, x, y] = lab(b);
  const c = Math.hypot(u, v),
    d = Math.hypot(x, y);
  return (
    Math.min(c, d) > 0.02 &&
    Math.hypot(l - k, u - x, v - y) < 0.07 &&
    u * x + v * y > c * d * Math.cos(Math.PI / 6)
  );
}

export function garmentDyes(src: ImageData, regions: Garment[]): Swatch[] {
  const focus = framing(src);
  const [x, y, w, h] = focus;
  const choices: Swatch[] = [];
  for (const [index, region] of regions.entries()) {
    if (region.excluded) continue;
    const { mask, W, H } = footprint(src, focus, region.polygons);
    const pixels = mask.reduce((s, n) => s + n, 0);
    if (!pixels) continue;
    // A boundary line, a jewel or some trim can be inside the model's
    // polygon. Prefer points with a stable neighborhood and a typical tone.
    const toneMap = region.wearer ? new Uint8Array(mask.length) : null;
    const samples: {
      cell: number;
      px: number;
      py: number;
      fit: number;
      inside: number;
      rough: number;
      anchor: number;
      value: number[];
    }[] = [];

    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const u = i % W,
        v = Math.floor(i / W);
      const px = x + Math.floor(((u + 0.5) * w) / W),
        py = y + Math.floor(((v + 0.5) * h) / H);
      const color = hex(src.data, 4 * (py * src.width + px));
      const value = lab(color),
        fit = affinity(region.tone, value);
      if (fit < 0.2) continue;
      let inside = 0,
        rough = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          if (u + dx < 0 || u + dx >= W || !mask[i + dy * W + dx]) continue;
          inside++;
          if (Math.abs(dx) + Math.abs(dy) === 1) {
            const a = x + Math.floor(((u + dx + 0.5) * w) / W),
              b = y + Math.floor(((v + dy + 0.5) * h) / H);
            const near = lab(hex(src.data, 4 * (b * src.width + a)));
            rough += Math.min(0.2, distance(near, value));
          }
        }
      const anchor = Math.min(
        1,
        ...(region.anchors ?? []).map(
          ([a, b]) =>
            Math.hypot(
              ((px - (a * src.width) / 1000) * W) / w,
              ((py - (b * src.height) / 1000) * H) / h,
            ) / Math.sqrt(pixels),
        ),
      );

      if (toneMap) toneMap[i] = 1;
      samples.push({ cell: i, px, py, fit, inside, rough, anchor, value });
    }
    // A misplaced polygon with almost no supporting pixels needs review.
    if (samples.length < Math.max(6, pixels * 0.05)) continue;
    const contains = (px: number, py: number) => {
      const u = Math.floor(((px + 0.5 - x) * W) / w),
        v = Math.floor(((py + 0.5 - y) * H) / h);
      return u >= 0 && u < W && v >= 0 && v < H && mask[v * W + u] !== 0;
    };
    // Read a one-cell radius on the original fabric. The reduced grid can
    // miss a well-placed reference point on a finely patterned sleeve.
    const nearby: number[][] = [];
    const first = region.anchors?.[0];
    if (first) {
      const cx = Math.floor((src.width * first[0]) / 1000),
        cy = Math.floor((src.height * first[1]) / 1000);
      const rx = Math.max(1, Math.round(w / W)),
        ry = Math.max(1, Math.round(h / H));
      // A point on a cuff or at the edge of the polygon is unreliable.
      // Keep using the garment median unless cloth extends on each side.
      if (
        contains(cx, cy) &&
        contains(cx - 3 * rx, cy) &&
        contains(cx + 3 * rx, cy) &&
        contains(cx, cy - 3 * ry) &&
        contains(cx, cy + 3 * ry)
      ) {
        for (let py = cy - ry; py <= cy + ry; py++)
          for (let px = cx - rx; px <= cx + rx; px++) {
            if (!contains(px, py)) continue;
            const val = lab(hex(src.data, 4 * (py * src.width + px)));
            if (affinity(region.tone, val) >= 0.2) nearby.push(val);
          }
      }
    }
    const center = representative(
      samples.map((p) => p.value),
      nearby,
    );
    const cost = (p: (typeof samples)[number]) =>
      distance(p.value, center) +
      0.03 * (1 - p.fit) +
      0.04 * (1 - p.inside / 25) +
      0.06 * p.rough +
      0.012 * p.anchor +
      (toneMap ? 0.045 * (1 - patchSupport(toneMap, W, p.cell)) : 0);
    const order = samples
      .map((p) => ({ p, cost: cost(p) }))
      .sort((a, b) => a.cost - b.cost);
    // Search genuine nearby source pixels. Never use a mean or an API color.
    const tried = new Set<string>();
    let best: Swatch | undefined,
      bestCost = Infinity;
    for (const { p, cost: base } of order) {
      if (base > bestCost || tried.size >= 512) break;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ]) {
        const px = p.px + dx,
          py = p.py + dy;
        if (!contains(px, py)) continue;
        if (
          region.wearer &&
          !onFabric(
            region.polygons,
            (1000 * (px + 0.5)) / src.width,
            (1000 * (py + 0.5)) / src.height,
          )
        )
          continue;
        const color = hex(src.data, 4 * (py * src.width + px));
        if (tried.has(color)) continue;
        tried.add(color);
        const value = lab(color);
        const deviation = distance(value, center);
        // Distance from the median affects preference only. When the lit
        // face has no playable match, a shaded fold can supply the answer.
        if (affinity(region.tone, value) < 0.2) continue;
        const recipe = dyeRecipe(color);
        if (!recipe) continue;
        const price = base + deviation + 0.001 * recipe.steps.length;
        if (price >= bestCost) continue;
        bestCost = price;
        best = {
          color,
          sample: [px, py],
          focus,
          recipe: recipe.steps.map((j) => pigments[j]),
          mixed: recipe.color,
          score: recipe.score,
          passed: true,
          garment: { ...region, index, pixels, viewPixels: W * H },
        };
      }
    }
    if (best) choices.push(best);
  }
  // Only another large, usable cloth surface can make a colour cue ambiguous.
  // A tiny cuff on the other figure must not penalize the main garment.
  for (const p of choices) {
    const g = p.garment!;
    if (
      g.wearer &&
      choices.some(
        (q) =>
          q.garment!.owner !== g.owner &&
          q.garment!.pixels >= 2 * frame.radius ** 2 &&
          (q.garment!.tone === g.tone || similarFabric(q.color, p.color)),
      )
    )
      g.sharedTone = true;
  }
  return choices;
}
