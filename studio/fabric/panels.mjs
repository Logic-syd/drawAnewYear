// Diagnostic for densely patterned clothing. No metadata, reference polygons
// or benchmark scores enter this computation. Work on the actual crop.
import { lab } from "../../src/core.ts";
import { painting } from "./texture.ts";
const dense = "纹样密，底色较零碎";
const mixed = "白圈内混入了较多其他颜色";
const fraction = (x) => Math.round(x * 10000) / 10000;

export function corroborate(
  src,
  regions,
  { color, frame, garment, sample, fabric },
  test,
) {
  const reasons = fabric?.reasons ?? [];
  const patterned = reasons.includes(dense);
  const no = (why) => ({ patterned, pass: false, why });
  if (!patterned) return no("没有密纹提示");
  if (reasons.some((t) => t !== dense && t !== mixed))
    return no("还有其他风险");
  const owner = garment?.owner;
  if (!frame || !owner || !garment.polygons?.length) return no("没有可靠归属");
  const { people, value } = painting(src, { regions });
  const target = painting(src, { regions: [garment] }).people;
  const { width: W, height: H } = src,
    [x0, y0, w, h] = frame.focus;
  const [cx, cy] = sample;
  if (
    cx < x0 ||
    cy < y0 ||
    cx >= x0 + w ||
    cy >= y0 + h ||
    x0 < 0 ||
    y0 < 0 ||
    x0 + w > W ||
    y0 + h > H
  )
    return no("圈心或题图越界");
  const [L, A, B] = lab(color);
  const mask = new Uint8Array(w * h);
  let total = 0,
    hits = 0,
    left = w,
    top = h,
    right = 0,
    bottom = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = x + x0 + (y + y0) * W;
      if (target[k] !== owner) continue;
      total++;
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
      // Keep crossed or disputed pixels in the denominator only.
      if (people[k] !== owner) continue;
      const [l, a, b] = value(k);
      const match =
        (L - l) ** 2 + (A - a) ** 2 + (B - b) ** 2 <= test.distance ** 2;
      if (match) hits++;
      mask[x + y * w] = match ? 2 : 1;
    }
  const origin = [cx - x0, cy - y0];
  if (!total || mask[origin[0] + origin[1] * w] !== 2)
    return no("圈心归属或原色不符");
  const radius = Math.max(1, Math.round(test.radiusFraction * Math.min(W, H)));
  const apart = Math.max(
    test.radiusGap * radius,
    test.apart * Math.hypot(right - left + 1, bottom - top + 1),
  );
  const offsets = [];
  for (let y = -radius; y <= radius; y++)
    for (let x = -radius; x <= radius; x++) {
      if (x * x + y * y <= radius * radius) offsets.push([x, y]);
    }
  function disk([x, y]) {
    let hit = 0,
      area = 0;
    for (const [dx, dy] of offsets) {
      const u = x + dx,
        v = y + dy;
      if (u < 0 || v < 0 || u >= w || v >= h) continue;
      const m = mask[u + v * w];
      if (m) area++;
      if (m === 2) hit++;
    }
    return {
      point: [x + x0, y + y0],
      coverage: fraction(area / offsets.length),
      fraction: fraction(hit / offsets.length),
      pass:
        hit / offsets.length >= test.fraction &&
        area / offsets.length >= test.coverage,
    };
  }
  const first = disk(origin);
  const evidence = {
    patterned,
    pass: false,
    first,
    whole: fraction(hits / total),
    radius,
    apart: fraction(apart),
    panels: [],
  };
  if (hits / total < test.whole)
    return { ...evidence, why: "整件同色覆盖不够" };
  if (!first.pass) return { ...evidence, why: "圈心附近的底料不足" };
  const separated = ([x, y], [a, b]) =>
    (x - a) ** 2 + (y - b) ** 2 >= apart ** 2;
  const choices = [];
  // A half-radius grid allows support to come from sleeves or separate
  // sides of a robe without treating every pixel as a new independent vote.
  const step = Math.max(1, Math.ceil(radius / 2));
  for (let y = top; y <= bottom; y += step)
    for (let x = left; x <= right; x += step) {
      if (mask[x + y * w] !== 2 || !separated([x, y], origin)) continue;
      const d = disk([x, y]);
      if (d.pass) choices.push(d);
    }
  choices.sort((a, b) => b.fraction - a.fraction || b.coverage - a.coverage);
  for (let i = 0; i < choices.length; i++) {
    for (let j = i + 1; j < choices.length; j++) {
      if (!separated(choices[i].point, choices[j].point)) continue;
      return {
        ...evidence,
        pass: true,
        panels: [choices[i], choices[j]],
        why: "圈心和另外两处均有同色底料",
      };
    }
  }
  return { ...evidence, why: "找不到两处离得足够远的底料" };
}
