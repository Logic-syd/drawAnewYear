import { lab, mix, score } from "../src/core.ts";
type Vec = number[];
const dist = (a: Vec, b: Vec) =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const recipes: { color: string; v: Vec; steps: Vec }[] = [];
function prepare(prefix: Vec = [], from = 0) {
  if (prefix.length) {
    const color = mix(prefix)!;
    recipes.push({ color, v: lab(color), steps: prefix });
  }
  if (prefix.length < 7)
    for (let i = from; i < 8; i++) prepare([...prefix, i], i);
}
export function solution(target: string) {
  if (!recipes.length) prepare();
  const v = lab(target);
  let best = recipes[0],
    min = Infinity;
  for (const r of recipes) {
    const d = dist(v, r.v);
    if (d < min || (d === min && r.steps.length < best.steps.length)) {
      min = d;
      best = r;
    }
  }
  return {
    steps: best.steps,
    score: score(target, best.color),
    color: best.color,
  };
}
export const hex = (data: Uint8ClampedArray, i: number) =>
  "#" +
  [0, 1, 2]
    .map((j) => data[i + j].toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
export function analyze(src: ImageData, mask: Uint8ClampedArray) {
  const { width: w, height: h, data } = src;
  let n = 0,
    sx = 0,
    sy = 0;
  for (let i = 0; i < mask.length; i += 4)
    if (mask[i + 3] >= 128) {
      n++;
      sx += (i / 4) % w;
      sy += Math.floor(i / 4 / w);
    }
  if (!n) return null;
  const focus = { n, x: Math.round(sx / n), y: Math.round(sy / n) };
  const at = (i: number) => ({
    ...focus,
    color: hex(data, i),
    sample: [(i / 4) % w, Math.floor(i / 4 / w)],
  });
  // Prefer interior pixels. Stratified sampling keeps large works inexpensive.
  const pixels: { i: number; v: Vec }[] = [];
  const stride = Math.max(1, Math.floor(n / 3000));
  let k = 0,
    first = -1;
  for (let i = 0; i < mask.length; i += 4) {
    if (mask[i + 3] < 128) continue;
    if (first < 0) first = i;
    if (k++ % stride !== 0) continue;
    if (n > 50 && [4, -4, w * 4, -w * 4].some((d) => !(mask[i + 3 + d] >= 128)))
      continue;
    pixels.push({ i, v: lab(hex(data, i)) });
  }
  if (!pixels.length) return at(first);
  const median = [0, 1, 2].map(
    (j) => pixels.map((p) => p.v[j]).sort((a, b) => a - b)[pixels.length >> 1],
  );
  pixels.sort((a, b) => dist(a.v, median) - dist(b.v, median));
  if (!recipes.length) prepare();
  const near = recipes.filter((r) => dist(r.v, median) < 0.055 ** 2);
  let best = pixels[0],
    cost = Infinity;
  if (near.length)
    for (const p of pixels) {
      const d = dist(p.v, median);
      if (d > 0.049 ** 2 || d > cost) break;
      for (const r of near) {
        const delta = dist(p.v, r.v);
        const value = d + delta * 3 + r.steps.length * 0.00001;
        if (delta <= (1.05 / 180) ** 2 && value < cost) {
          best = p;
          cost = value;
        }
      }
    }
  return at(best.i);
}
