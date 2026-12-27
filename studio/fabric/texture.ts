// Check the selected textile against the image itself. Coordinates always
// refer to the unmarked image, including in the smaller phone crop.
import { lab, pigments } from "../../src/core.ts";
import { hex } from "../analyze.ts";
import { phoneBox } from "../autoFrame.ts";
import { dyeRecipe } from "../dyeRecipe.ts";
import type { Garment } from "../garmentDyes.ts";
import type { Curated } from "../curate.ts";
import type { Scene } from "../scene.ts";

type Color = number[];
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const round = (x: number) => Math.round(10000 * x) / 10000;
const sq = (n: number) => n * n;
const tint = (a: Color, b: Color) => sq(a[1] - b[1]) + sq(a[2] - b[2]);
const gap = (a: Color, b: Color, light = 1) =>
  sq(light * (a[0] - b[0])) + tint(a, b);
type Point = { x: number; y: number; v: Color; color: string };

// Fill horizontal runs rather than testing every polygon for every pixel.
// The union includes dark folds, gaps between sleeves are never filled.
function spans(
  src: ImageData,
  g: Garment,
  paint: (start: number, end: number) => void,
) {
  const W = src.width,
    H = src.height;
  for (const poly of g.polygons) {
    const ys = poly.map((p) => (p[1] * H) / 1000);
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(H, Math.ceil(Math.max(...ys)));
    const col = (u: number) =>
      Math.max(0, Math.min(W, Math.ceil((u * W) / 1000 - 0.5)));
    for (let y = y0; y < y1; y++) {
      const v = ((y + 0.5) * 1000) / H,
        xs: number[] = [];
      for (let j = 0, k = poly.length - 1; j < poly.length; k = j++) {
        const [u, a] = poly[k],
          [x, b] = poly[j];
        if (a > v !== b > v) xs.push(u + ((v - a) * (x - u)) / (b - a));
      }
      xs.sort((a, b) => a - b);
      for (let j = 0; j + 1 < xs.length; j += 2) {
        const left = col(xs[j]),
          right = col(xs[j + 1]);
        if (right > left) paint(y * W + left, y * W + right);
      }
    }
  }
}

export function painting(src: ImageData, scene: Scene) {
  const W = src.width,
    H = src.height;
  const people = new Int32Array(W * H);
  for (const g of scene.regions) {
    if (!g.owner) continue;
    const owner = g.owner;
    spans(src, g, (start, end) => {
      for (let i = start; i < end; i++)
        people[i] = !people[i] || people[i] === owner ? owner : -1;
    });
  }
  // Reuse the conversion at repeated probes, bounded to this one image.
  const cache = new Map<number, Color>();
  function value(i: number) {
    const rgb = src.data,
      off = i * 4;
    const key = (rgb[off] << 16) | (rgb[off + 1] << 8) | rgb[off + 2];
    let v = cache.get(key);
    if (!v) {
      v = lab(hex(rgb, off));
      if (cache.size < 65536) cache.set(key, v);
    }
    return v;
  }
  const sky: Point[] = [];
  const step = Math.max(1, Math.ceil(Math.sqrt((W * H) / 6400)));
  for (let y = step >> 1; y < H; y += step)
    for (let x = step >> 1; x < W; x += step) {
      const i = x + y * W;
      if (!people[i]) sky.push({ x, y, v: value(i), color: "" });
    }
  return { src, value, people, sky };
}
type Painting = ReturnType<typeof painting>;
type Measured = Curated &
  Required<Pick<Curated, "frame" | "garment" | "cloth">>;

// Sample a disk with roughly equal-area rings. One disk follows source
// detail, the other follows the size of the marker on a small phone.
const disk: [number, number][] = [];
for (let i = 0; i < 6; i++)
  for (let j = 0, n = 4 + 6 * i; j < n; j++) {
    const theta = ((j + 0.37 * i) * 2 * Math.PI) / n;
    disk.push([
      ((i + 0.62) * Math.cos(theta)) / 6,
      ((i + 0.62) * Math.sin(theta)) / 6,
    ]);
  }
const offsets = (r: number) =>
  disk.map(([x, y]) => [Math.round(x * r), Math.round(y * r)]);
export type Fabric = {
  ground: number;
  support: number;
  field: number;
  core: number;
  ring: number;
  interior: number;
  overlap: number;
  uniformity: number;
  rank: number;
  basis?: string;
  reasons: string[];
  original?: { sample: [number, number]; color: string };
};
export type Textile = Curated & { fabric?: Fabric };

export function examine(image: Painting, item: Curated): Textile {
  if (!item.garment || !item.cloth || !item.frame) return item;
  const p = item as Measured;
  const { src, people, sky, value } = image;
  const { width: W, height: H } = src,
    { garment: g, frame: f } = p;
  const mask = new Uint8Array(W * H);
  let minX = W,
    maxX = 0,
    minY = H,
    maxY = 0;
  spans(src, g, (start, end) => {
    mask.fill(1, start, end);
    minX = Math.min(minX, start % W);
    maxX = Math.max(maxX, (end - 1) % W);
    minY = Math.min(minY, Math.floor(start / W));
    maxY = Math.max(maxY, Math.floor(start / W));
  });
  const [left, top, w, h] = f.focus;
  const scale = Math.min(phoneBox.width / w, phoneBox.height / h);
  const margin = (x: number, y: number) =>
    Math.min(
      x + 0.5 - left,
      y + 0.5 - top,
      left + w - x - 0.5,
      top + h - y - 0.5,
    ) * scale;
  const [a, b] = p.sample;
  const original: Point = { x: a, y: b, v: lab(p.color), color: p.color };
  const sourceRadius = Math.max(1.7, Math.min(W, H) / 84);
  const narrow = offsets(sourceRadius);
  const wide = offsets(7 / scale);
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < W && y < H && mask[x + W * y] === 1;
  const valid = (x: number, y: number) =>
    inside(x, y) && margin(x, y) >= 10 && people[x + W * y] === g.owner;
  const dx = maxX - minX + 1,
    dy = maxY - minY + 1;
  const stride = Math.max(1, Math.ceil(Math.sqrt((dx * dy) / 6200)));
  const samples: Point[] = [];
  for (let y = minY + (stride >> 1); y <= maxY; y += stride) {
    for (let x = minX + (stride >> 1); x <= maxX; x += stride) {
      if (!inside(x, y)) continue;
      samples.push({ x, y, v: value(x + W * y), color: "" });
    }
  }
  if (!samples.length) return p;

  function local(q: Point, steps: number[][]) {
    let dye = 0,
      area = 0,
      crossing = 0;
    for (const [du, dv] of steps) {
      const x = q.x + du,
        y = q.y + dv;
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const i = x + W * y;
      if (people[i] && people[i] !== g.owner) {
        crossing++;
        continue;
      }
      if (!mask[i]) continue;
      area++;
      // A soft contribution keeps folds in the same fabric. A contrasting
      // border doesn't count as repeated cloth of the proposed colour.
      dye += 1 / (1 + sq(gap(q.v, value(i), 0.84) / sq(0.064)));
    }
    return {
      dye: dye / steps.length,
      area: area / steps.length,
      crossing: crossing / steps.length,
    };
  }
  function nearby(q: Point) {
    const core = local(q, narrow),
      ring = local(q, wide);
    // Dense fabric fully inside both views. The penalty for moving is
    // continuous in colour, not in distance along a single garment.
    return {
      q,
      core,
      ring,
      quality:
        0.45 * core.dye +
        0.32 * ring.dye +
        0.14 * ring.area +
        0.09 * core.area -
        0.43 * ring.crossing -
        (0.07 * Math.sqrt(gap(q.v, original.v, 0.63))) / 0.066 -
        0.09 * (valid(q.x, q.y) ? 0 : 1),
    };
  }
  const first = nearby(original);
  const kernel = (v: Color, t: Color) =>
    1 / (1 + sq(gap(v, t, 0.6) / sq(0.048)));
  const support = (t: Color) =>
    samples.reduce((s, q) => s + kernel(q.v, t), 0) / samples.length;
  const mass = support(original.v);
  // Shading may move up and down the lightness axis. Narrow the permitted
  // tint change when the original swatch already has very little chroma.
  const tolerance = Math.min(
    0.034,
    0.009 + 0.42 * Math.hypot(original.v[1], original.v[2]),
  );
  const similar = (v: Color) =>
    gap(v, original.v) < sq(0.115) && tint(v, original.v) < sq(tolerance);
  let best = first,
    solution: ReturnType<typeof dyeRecipe>;
  const needsSearch =
    first.core.dye < 0.54 ||
    first.ring.dye < 0.42 ||
    first.ring.crossing > 0.04 ||
    !valid(a, b);
  if (needsSearch) {
    // Compare other visible pieces before looking for a valid recipe.
    // Aim for the same dye in a clearer place, never an invented average.
    const probes = samples.filter((q) => similar(q.v) && valid(q.x, q.y));
    const jump = Math.max(1, Math.ceil(probes.length / 520));
    const options = [
      first,
      ...probes.filter((_, i) => !(i % jump)).map(nearby),
    ].sort((a, b) => b.quality - a.quality);
    for (const trial of options.slice(0, 64)) {
      if (trial.quality < best.quality - 0.095) break;
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
        [1, 1],
        [-1, -1],
        [1, -1],
        [-1, 1],
      ]) {
        const x = trial.q.x + u,
          y = trial.q.y + v;
        if (!valid(x, y)) continue;
        const i = x + y * W,
          vector = value(i);
        if (!similar(vector)) continue;
        const color = hex(src.data, 4 * i);
        const here = nearby({ x, y, v: vector, color });
        if (
          here.quality <= best.quality ||
          here.quality < first.quality + 0.029
        )
          continue;
        if (
          here.core.dye + 0.018 < first.core.dye ||
          here.ring.dye + 0.025 < first.ring.dye
        )
          continue;
        const r = dyeRecipe(color);
        if (!r || support(vector) < 0.9 * mass) continue;
        best = here;
        solution = r;
      }
    }
  }
  const { q, core, ring } = best;
  // How visible would the same colour be outside every person's clothing?
  // Sample the nearby setting as well as the whole painting. Old silk and
  // a wooden table can be much closer to a coat than to its skirt.
  let surround = 0,
    weight = 0;
  for (const r of sky) {
    const ux = Math.max(0, minX - r.x, r.x - maxX) / dx,
      uy = Math.max(0, minY - r.y, r.y - maxY) / dy;
    const w = 0.08 + 0.92 / (1 + 3 * (ux * ux + uy * uy));
    surround += w * kernel(q.v, r.v);
    weight += w;
  }
  const totals = new Float32Array(64),
    matches = new Float32Array(64);
  let solid = 0;
  for (const r of samples) {
    const tile =
      Math.min(7, Math.floor((8 * (r.x - minX)) / dx)) +
      8 * Math.min(7, Math.floor((8 * (r.y - minY)) / dy));
    const s = kernel(q.v, r.v);
    totals[tile]++;
    matches[tile] += s;
    if (gap(q.v, r.v, 0.65) < sq(0.06)) solid++;
  }
  const ground = surround / (weight || 1);
  const fabric: Fabric = {
    support: round(solution ? support(q.v) : mass),
    ground: round(ground),
    field: round(
      matches.reduce(
        (s, k, j) => s + (totals[j] ? (k * k) / totals[j] : 0),
        0,
      ) / samples.length,
    ),
    core: round(core.dye),
    ring: round(ring.dye),
    interior: round(ring.area),
    overlap: round(
      Math.max(core.crossing, ring.crossing, valid(q.x, q.y) ? 0 : 1),
    ),
    uniformity: round(solid / samples.length),
    rank: p.cloth.rank,
    reasons: [],
  };
  if (!solution) return { ...p, fabric };
  fabric.original = { sample: [a, b], color: p.color };
  const sample: [number, number] = [q.x, q.y];
  const frame = {
    ...f,
    margin: Math.round(margin(q.x, q.y) * 100) / 100,
    localSample: [q.x - left, q.y - top] as [number, number],
  };
  return {
    ...p,
    sample,
    frame,
    color: q.color,
    recipe: solution.steps.map((i) => pigments[i]),
    mixed: solution.color,
    score: solution.score,
    fabric,
  };
}
