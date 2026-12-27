import { lab, pigments } from "../src/core.ts";
import { hex } from "./analyze.ts";
import { dyeRecipe } from "./dyeRecipe.ts";
import { phoneView, prominent } from "./visibility.ts";
import { framing } from "./wardrobe.ts";
import { dyePriority, type Swatch } from "./palette.ts";

type Point = { i: number; v: number[]; noise: number };
const distance = (a: number[], b: number[]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function swatches(src: ImageData) {
  const { width: w, data } = src;
  const focus = framing(src);
  const [x0, y0, fw, fh] = focus;
  const measure = phoneView(src, focus);
  const buckets = new Map<number, Point[]>();
  const step = Math.max(1, Math.ceil(Math.sqrt((fw * fh) / 72000)));
  const mx = Math.max(2, Math.floor(fw * 0.05)),
    my = Math.max(2, Math.floor(fh * 0.05));
  let sumA = 0,
    sumB = 0,
    total = 0;
  for (let y = y0 + my; y < y0 + fh - my; y += step)
    for (let x = x0 + mx; x < x0 + fw - mx; x += step) {
      const i = 4 * (y * w + x);
      if (data[i + 3] !== 255) continue;
      const v = lab(hex(data, i)),
        [l, a, b] = v;
      sumA += a;
      sumB += b;
      total++;
      if (l < 0.29 || l > 0.89 || Math.hypot(a, b) < 0.018) continue;
      let noise = 0;
      for (const d of [-4, 4, -4 * w, 4 * w])
        for (let j = 0; j < 3; j++)
          noise += Math.abs(data[i + j] - data[i + j + d]);
      if (noise > 174) continue;
      const key =
        Math.round(l * 25) * 4096 +
        Math.round(a * 28) * 64 +
        Math.round(b * 28);
      const points = buckets.get(key) ?? [];
      points.push({ i, v, noise });
      buckets.set(key, points);
    }
  const groups = [];
  for (const points of buckets.values()) {
    if (points.length < 5) continue;
    const center = [0, 1, 2].map(
      (j) => points.reduce((s, p) => s + p.v[j], 0) / points.length,
    );
    const [, a, b] = center,
      c = Math.hypot(a, b),
      contrast = Math.hypot(a - sumA / total, b - sumB / total);
    if (contrast < 0.032 && c < 0.095) continue;
    // Coarse pass only. Scattered pixels don't contribute to the final area.
    const rank = Math.sqrt(points.length) * (0.05 + c + contrast);
    groups.push({ points, center, rank });
  }
  groups.sort((a, b) => b.rank - a.rank);
  const picks: Swatch[] = [];
  const xy = (p: Point) => [(p.i / 4) % w, Math.floor(p.i / 4 / w)];
  for (const { points, center } of groups.slice(0, 48)) {
    const estimate = measure(center);
    // Compare points of the same hue by the size of their own patch and
    // support underneath the marker. Prefer its interior over a sharp edge.
    const ranked = points
      .map((p) => {
        const v = estimate(xy(p));
        const cost =
          distance(center, p.v) +
          p.noise * 0.00012 -
          Math.min(20, v.areaPercent) * 0.003 -
          v.centerPercent * 0.0005 +
          (prominent(v) ? 0 : 0.12) +
          (v.background ? 0.2 : 0);
        return { p, cost };
      })
      .sort((a, b) => a.cost - b.cost);
    const tried = new Set<string>();
    for (const { p } of ranked) {
      const color = hex(data, p.i);
      if (tried.has(color)) continue;
      tried.add(color);
      if (tried.size > 48) break;
      const r = dyeRecipe(color);
      if (!r) continue;
      const sample = xy(p);
      const visibility = measure(p.v)(sample);
      if (visibility.background) break;
      picks.push({
        sample,
        color,
        focus,
        visibility,
        recipe: r.steps.map((j) => pigments[j]),
        score: r.score,
        passed: true,
        mixed: r.color,
      });
      break;
    }
  }
  // Suppress near-duplicates only after inspecting the actual patches.
  const result: Swatch[] = [];
  for (const p of picks.sort((a, b) => dyePriority(b) - dyePriority(a))) {
    if (result.every((q) => distance(lab(q.color), lab(p.color)) >= 0.075))
      result.push(p);
    if (result.length >= 8) break;
  }
  return result;
}
