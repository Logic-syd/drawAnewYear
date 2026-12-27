// Use model outlines as evidence for a textile, never as exact masks or colours.
// Neither the filename nor a list of expected garments is available here.
import { lab, pigments } from "../src/core.ts";
import { hex } from "./analyze.ts";
import {
  phoneBox,
  type ClothingFrame,
  type FramedSwatch,
} from "./autoFrame.ts";
import { dyeRecipe } from "./dyeRecipe.ts";
import { similarFabric, type Garment } from "./garmentDyes.ts";
import { dyePriority, usableDye, planDyes } from "./palette.ts";
import type { Scene } from "./scene.ts";
import { frame } from "./visibility.ts";

type Vec = number[];
type Pixel = {
  x: number;
  y: number;
  color: string;
  v: Vec;
  fit: number;
  anchor: number;
  panel: number;
  cell: number;
};
type Cloth = {
  coverage: number; // share of the predicted cloth close to this pixel
  patch: number; // similar pixels around the point at display size
  affinity: number; // approximate match to the model's colour family
  contrast: number; // relative to the rest of the painting
  rank: number;
  multipleWearers?: boolean;
  breadth: number;
  separation: number;
};
export type Curated = FramedSwatch & { cloth?: Cloth };
const round = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const sq = (n: number) => n * n;
const diff = (a: Vec, b: Vec) =>
  sq(a[0] - b[0]) + sq(a[1] - b[1]) + sq(a[2] - b[2]);
const chroma = (a: Vec) => Math.hypot(a[1], a[2]);

// Slightly broader along the lightness axis to retain a shaded fold.
// Do not change any original pixels or the target when estimating a cast.
const fabricDistance = (a: Vec, b: Vec) =>
  sq((a[0] - b[0]) * 0.65) + sq(a[1] - b[1]) + sq(a[2] - b[2]);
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
function family(tone: string | undefined, v: Vec, paper: Vec) {
  const [l, a, b] = v;
  const c = chroma(v);
  if (!tone) return 1;
  if (!axes[tone]) {
    const neutral = 1 / (1 + sq(c / 0.066));
    if (tone === "白") return neutral * clamp((l - 0.32) / 0.5);
    if (tone === "黑") return neutral * clamp((0.69 - l) / 0.38);
    return neutral;
  }
  const score = (u: number, w: number) => {
    const angle = (Math.atan2(w, u) * 180) / Math.PI;
    const d = Math.min(
      ...axes[tone].map((t) => Math.abs(((angle - t + 540) % 360) - 180)),
    );
    return (0.25 + 0.75 * clamp(Math.hypot(u, w) / 0.05)) / (1 + sq(d / 36));
  };
  // Faded green on a yellow silk ground may look olive or almost grey.
  // Limit compensation so that a neutral sheet cannot create vivid fabric.
  const k = 0.62 * Math.min(1, l / (paper[0] || 1));
  return Math.max(
    score(a, b),
    0.92 * score(a - k * paper[1], b - k * paper[2]),
  );
}

function inside(poly: Garment["polygons"], x: number, y: number) {
  return poly.some((points) => {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [u, v] = points[i],
        [a, b] = points[j];
      if (v > y !== b > y && x < u + ((y - v) * (a - u)) / (b - v)) hit = !hit;
    }
    return hit;
  });
}
function measureArt(src: ImageData) {
  const grid: Vec[] = [],
    paper = [0, 0, 0];
  const d = Math.max(1, Math.ceil(Math.sqrt((src.width * src.height) / 3000)));
  for (let y = d >> 1; y < src.height; y += d)
    for (let x = d >> 1; x < src.width; x += d) {
      const v = lab(hex(src.data, 4 * (x + y * src.width)));
      grid.push(v);
      v.forEach((v, i) => (paper[i] += v));
    }
  return { grid, paper: paper.map((v) => v / (grid.length || 1)) };
}
type Art = ReturnType<typeof measureArt>;

function sampleCloth(src: ImageData, g: Garment, f: ClothingFrame, art: Art) {
  const W = src.width,
    H = src.height;
  const [left, top, w, h] = f.focus;
  const scale = Math.min(phoneBox.width / w, phoneBox.height / h);
  const corners = g.polygons.flat();
  if (!corners.length) return;
  const xs = corners.map((p) => (p[0] * W) / 1000),
    ys = corners.map((p) => (p[1] * H) / 1000);
  const x0 = Math.max(left, Math.floor(Math.min(...xs))),
    x1 = Math.min(left + w, Math.ceil(Math.max(...xs))),
    y0 = Math.max(top, Math.floor(Math.min(...ys))),
    y1 = Math.min(top + h, Math.ceil(Math.max(...ys)));
  const d = Math.max(1, Math.ceil(Math.sqrt(((x1 - x0) * (y1 - y0)) / 13500)));
  const side = Math.sqrt(f.displayArea) / scale;
  const anchors = (g.anchors ?? []).map(([u, v]) => [
    (u * W) / 1000,
    (v * H) / 1000,
  ]);
  const inCloth = (x: number, y: number) =>
    x >= left &&
    x < left + w &&
    y >= top &&
    y < top + h &&
    inside(g.polygons, ((x + 0.5) * 1000) / W, ((y + 0.5) * 1000) / H);
  const get = (x: number, y: number) => hex(src.data, 4 * (x + W * y));
  // Prefer one of the larger visible panels, e.g. the robe below a
  // crossed arm. Disjoint sleeves count towards visibility regardless.
  const areas = g.polygons.map((poly) =>
    Math.abs(
      poly.reduce((sum, [x, y], j) => {
        const [u, v] = poly[(j + 1) % poly.length];
        return sum + x * v - y * u;
      }, 0),
    ),
  );
  const largest = Math.max(1, ...areas);
  function point(x: number, y: number): Pixel {
    let area = 0;
    for (const [j, poly] of g.polygons.entries())
      if (
        areas[j] > area &&
        inside([poly], ((x + 0.5) * 1000) / W, ((y + 0.5) * 1000) / H)
      )
        area = areas[j];
    const panel = Math.sqrt(area / largest);
    const color = get(x, y),
      v = lab(color),
      fit = family(g.tone, v, art.paper);
    const anchor = Math.max(
      0,
      ...anchors.map(
        ([u, t], j) =>
          (j ? 0.75 : 1) /
          (1 + (sq(x + 0.5 - u) + sq(y + 0.5 - t)) / sq(0.36 * side)),
      ),
    );
    const cell =
      (Math.round(v[0] * 42) * 128 + Math.round(v[1] * 62)) * 128 +
      Math.round(v[2] * 62);
    return { x, y, color, v, fit, anchor, panel, cell };
  }
  const points: Pixel[] = [],
    bins = new Map<number, { n: number; v: Vec }>();
  for (let y = y0 + (d >> 1); y < y1; y += d)
    for (let x = x0 + (d >> 1); x < x1; x += d) {
      if (!inCloth(x, y)) continue;
      const p = point(x, y);
      points.push(p);
      const b = bins.get(p.cell);
      const weight =
        (0.5 + 0.5 * p.panel) * (0.35 + 0.65 * p.anchor) * (0.1 + sq(p.fit));
      if (b) b.n += weight;
      else bins.set(p.cell, { n: weight, v: p.v });
    }
  if (points.length < 6) return;
  // Look for a populated mode, not the arithmetic mean of different
  // materials. A smooth outlier or bright embroidery cannot win alone.
  const modes = [...bins.values()].sort((a, b) => b.n - a.n);
  function density(v: Vec) {
    let mass = 0;
    for (const q of modes)
      mass += q.n / (1 + sq(fabricDistance(q.v, v) / sq(0.052)));
    return mass;
  }
  const best = modes
    .slice(0, 72)
    .map((b) => ({
      v: b.v,
      d: density(b.v) * (0.42 + 0.58 * family(g.tone, b.v, art.paper)),
    }))
    .sort((a, b) => b.d - a.d)[0];
  const center = best.v;
  const permitted = (x: number, y: number) =>
    Math.min(
      x + 0.5 - left,
      y + 0.5 - top,
      left + w - x - 0.5,
      top + h - y - 0.5,
    ) *
      scale >=
    10;
  const prior = (p: Pixel) => {
    const dist = Math.sqrt(fabricDistance(p.v, center));
    return (
      0.44 / (1 + sq(dist / 0.061)) +
      0.32 * p.fit +
      0.13 * p.anchor +
      0.26 * p.panel +
      0.08 / (1 + sq((p.v[0] - center[0]) / 0.075))
    );
  };
  const shortlist = points
    .filter((p) => permitted(p.x, p.y))
    .map((p) => ({ p, base: prior(p) }))
    .sort((a, b) => b.base - a.base);
  const attempts = new Set<string>();
  type Recipe = NonNullable<ReturnType<typeof dyeRecipe>>;
  let pick:
    { p: Pixel; solution: Recipe; quality: number; patch: number } | undefined;
  for (let i = 0; i < shortlist.length && i < 2400; i++) {
    const { p, base } = shortlist[i];
    if (pick && (base + 0.65 <= pick.quality || i >= 520)) break;
    // Many colours between the brush recipes are impossible. Search
    // adjacent real pixels without ever snapping an answer to a recipe.
    for (const [a, b] of i < 120 ? cross : origin) {
      const x = p.x + a,
        y = p.y + b;
      if ((a || b) && (!permitted(x, y) || !inCloth(x, y))) continue;
      const t = a || b ? point(x, y) : p;
      const key =
        t.color +
        ":" +
        Math.floor((x * scale) / 2) +
        ":" +
        Math.floor((y * scale) / 2);
      if (attempts.has(key)) continue;
      attempts.add(key);
      const initial = prior(t);
      if (
        t.fit < 0.07 ||
        initial < 0.31 ||
        (pick && initial + 0.65 <= pick.quality)
      )
        continue;
      const solution = dyeRecipe(t.color);
      if (!solution) continue;
      let inner = 0,
        patch = 0,
        local = 0;
      for (const [dx, dy] of probes) {
        const u = Math.round(x + dx / scale),
          v = Math.round(y + dy / scale);
        if (!inCloth(u, v)) continue;
        const distance = diff(t.v, lab(get(u, v)));
        if (distance <= sq(0.07)) {
          patch++;
          if (dx * dx + dy * dy <= 4) inner++;
        }
        local += 1 / (1 + distance / sq(0.046));
      }
      inner /= 25;
      patch /= probes.length;
      local /= probes.length;
      const quality = initial + 0.19 * patch + 0.25 * local + 0.21 * inner;
      if (!pick || pick.quality < quality)
        pick = { p: t, solution, quality, patch };
    }
  }
  if (!pick) return;
  const { p, patch, solution } = pick;
  const close = (v: Vec) => fabricDistance(p.v, v) < sq(0.06);
  const coverage = points.filter((q) => close(q.v)).length / points.length;
  const background = art.grid.filter(close).length / (art.grid.length || 1);
  const contrast = coverage / (0.06 + coverage + background * 3);
  // Independent of the coverage of the entire garment, estimate how much
  // cloth surrounds the answer at a slightly larger scale than the ring.
  let mass = 0,
    area = 0;
  for (let dy = -11; dy <= 11; dy += 2)
    for (let dx = -11; dx <= 11; dx += 2) {
      if (dx * dx + dy * dy > 121) continue;
      area++;
      const u = p.x + Math.round(dx / scale),
        v = p.y + Math.round(dy / scale);
      if (!inCloth(u, v)) continue;
      const value = lab(get(u, v));
      if (fabricDistance(value, p.v) < sq(0.09)) mass++;
    }
  const cloth = {
    breadth: round(mass / (area || 1)),
    separation: round(Math.hypot(p.v[1] - art.paper[1], p.v[2] - art.paper[2])),
    coverage: round(coverage),
    patch: round(patch),
    affinity: round(p.fit),
    contrast: round(contrast),
    rank: 0,
  };
  return { p, solution, cloth };
}

const origin = [[0, 0]],
  cross = [...origin, [1, 0], [0, 1], [-1, 0], [0, -1]];
const probes = [...origin];
// Two inner rings and a wider band of cloth visible inside the marker.
for (const [radius, n] of [
  [1, 10],
  [1.9, 14],
  [3.1, 12],
  [5.3, 12],
]) {
  for (let i = 0; i < n; i++)
    probes.push([
      radius * Math.cos((i * Math.PI * 2) / n),
      radius * Math.sin((i * Math.PI * 2) / n),
    ]);
}

// Compare the textile in the composition and the actual phone crop.
// Relative position or brightness alone must not make an item the answer.
export function priority(p: Curated) {
  if (!p.cloth || !p.garment || !p.frame) return dyePriority(p);
  const { pixels, index, layer, label, tone, sharedTone } = p.garment;
  const { coverage, patch, contrast, affinity, breadth, separation } = p.cloth;
  const full = Math.sqrt(pixels);
  const shown = Math.sqrt(p.frame.displayArea);
  const prominence = 0.78 * full + 0.22 * shown;
  const accessory = ["衣袖", "披帛", "裙摆"].includes(label);
  const over = layer === "外罩" && ["马甲", "外衣", "外袍"].includes(label);
  const neutral = tone === "灰" ? 0.66 : tone === "白" ? 0.74 : 1;
  // A broad, clear inner sleeve can be more readable than a patterned outer layer.
  const importance = accessory
    ? 0.57
    : over
      ? 1.26
      : layer === "主衣"
        ? 1.13
        : layer === "内搭"
          ? 0.9 +
            0.2 * clamp((coverage - 0.5) / 0.3) * clamp((patch - 0.65) / 0.25)
          : 1;
  const c = Math.min(0.1, chroma(lab(p.color)));
  // A strong match to the paper or silk ground and a broken patch together
  // make a dye hard to locate. Keep every fold in the measured garment area.
  const breaks = clamp((0.9 - patch) / 0.2);
  const merges = clamp((0.04 - separation) / 0.02);
  const legibility = 1 - 0.6 * merges * breaks;
  // Do not penalise an expanse of plain light fabric twice for appearing
  // on two people if it fills the whole marker and extends well beyond it.
  const plain =
    neutral < 1 && sharedTone
      ? clamp((Math.min(patch, breadth) - 0.7) / 0.3)
      : 0;
  const distinction = neutral * (sharedTone ? 0.69 : 1);
  // The scene request explicitly asks for a principal, conspicuous garment first.
  const proposal =
    p.cloth.multipleWearers && !sharedTone && index === 0 && layer === "主衣"
      ? 1.24
      : 1;
  const quality =
    0.38 +
    0.15 * clamp(coverage / 0.52) +
    0.29 * patch +
    0.23 * contrast +
    0.17 * affinity;
  return round(
    (proposal *
      prominence *
      quality *
      importance *
      (1 + c * 4.5) *
      legibility *
      (distinction + (1 - distinction) * plain)) /
      (1 + 0.09 * Math.min(3, index)),
  );
}
export function lead<T extends Curated>(swatches: T[]) {
  return swatches
    .filter((p) => usableDye(p) && !p.frame?.small)
    .sort(
      (a, b) => priority(b) - priority(a) || a.color.localeCompare(b.color),
    )[0];
}
export function arrange<T extends Curated & { folder: string; source: string }>(
  entries: T[],
) {
  if (!entries.some((p) => p.cloth)) return planDyes(entries);
  // Choose per painting first. Existing batch diversity only influences order.
  const groups = new Map<string, T[]>();
  for (const p of entries) {
    const group = groups.get(p.folder) ?? [];
    group.push(p);
    groups.set(p.folder, group);
  }
  return planDyes(
    [...groups.values()].flatMap((list) => {
      const pick = lead(list);
      return pick ? [pick] : [];
    }),
  );
}

export function curate(
  src: ImageData,
  scene: Scene,
  base: ClothingFrame[],
  folder: string,
) {
  const frames = base.map(
    ({ file, warning, localSample, margin, ...f }): ClothingFrame => f,
  );
  if (frames.length !== scene.regions.length)
    throw Error("取景与衣物数量不一致");
  const art = measureArt(src),
    swatches: Curated[] = [];
  const { width: W, height: H } = src,
    k = Math.min(frame.width / W, frame.height / H);
  const viewPixels = Math.round(W * k) * Math.round(H * k);
  for (const [index, g] of scene.regions.entries()) {
    if (
      g.excluded ||
      g.wearer?.kind !== "女子" ||
      g.wearer.disputed ||
      g.wearer.id !== g.owner
    )
      continue;
    const f = frames[index];
    if (f.index !== index || f.owner !== g.owner)
      throw Error("取景与穿着者不一致");
    const [left, top, w, h] = f.focus;
    const pixels = Math.round((w * h * k * k * f.areaPercent) / 100);
    const observed = sampleCloth(src, g, f, art);
    if (!observed) continue;
    const { p, solution, cloth } = observed;
    // Reject isolated specks even if their exact RGB admits a good recipe.
    if (cloth.coverage < 0.075 || cloth.patch < 0.24) continue;
    const { x, y } = p;
    const choice: Curated = {
      color: p.color,
      sample: [x, y],
      focus: f.focus,
      selectionFocus: [0, 0, W, H],
      frame: f,
      garment: { ...g, index, pixels, viewPixels },
      cloth,
      recipe: solution.steps.map((j) => pigments[j]),
      mixed: solution.color,
      score: solution.score,
      passed: true,
    };
    f.localSample = [x - left, y - top];
    const u = x - left + 0.5,
      v = y - top + 0.5;
    f.margin =
      Math.round(
        Math.min(u, v, w - u, h - v) *
          Math.min(phoneBox.width / w, phoneBox.height / h) *
          100,
      ) / 100;
    if (usableDye(choice))
      f.file =
        folder +
        "/" +
        (f.mode === "full" ? "image.png" : "frames/" + (index + 1) + ".png");
    swatches.push(choice);
  }
  for (const p of swatches) {
    const g = p.garment!;
    if (
      swatches.some(
        (q) =>
          q.garment!.owner !== g.owner &&
          usableDye(q) &&
          (g.layer === "下装") === (q.garment!.layer === "下装") &&
          (q.garment!.tone === g.tone ||
            (similarFabric(q.color, p.color) &&
              diff(lab(q.color), lab(p.color)) < sq(0.047))),
      )
    )
      g.sharedTone = true;
    p.cloth!.multipleWearers = swatches.some(
      (q) => q.garment!.owner !== g.owner && usableDye(q),
    );
    p.cloth!.rank = priority(p);
  }
  return { frames, swatches };
}
