import { lab, Game, pigments, score } from "../src/core.ts";
import { hex } from "./analyze.ts";
export type Candidate = {
  sample: number[];
  color: string;
  mask: string;
  name: string;
  n: number;
  areaPercent: number;
  recipe: string[];
  mixed: string;
  score: number;
  passed: boolean;
};
export const delta = (a: string, b: string) => {
  const v = lab(a),
    w = lab(b);
  return Math.hypot(...v.map((n, i) => n - w[i]));
};
async function decode(bytes: Uint8Array) {
  const img = await createImageBitmap(
    new Blob([new Uint8Array(bytes)], { type: "image/png" }),
  );
  const c = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
  c.drawImage(img, 0, 0);
  img.close();
  return c.getImageData(0, 0, c.canvas.width, c.canvas.height);
}
export async function inspect(
  files: Record<string, Uint8Array>,
  parts: Candidate[],
) {
  const src = await decode(files["image.png"]);
  const { width: w, height: h } = src;
  const occupied = new Uint8Array(w * h);
  const checks = [];
  for (const [j, p] of parts.entries()) {
    const errors: string[] = [],
      warnings: string[] = [];
    const mask = await decode(files[p.mask]);
    if (mask.width !== w || mask.height !== h) errors.push("蒙版尺寸错误");
    const [x, y] = p.sample,
      offset = (y * w + x) * 4;
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      x >= w ||
      y < 0 ||
      y >= h ||
      !(mask.data[offset + 3] >= 128)
    )
      errors.push("取样点在区域外");
    if (hex(src.data, offset) !== p.color) errors.push("目标色与底图不一致");
    let area = 0,
      overlap = 0,
      border = 0;
    const thumb = new OffscreenCanvas(w, h),
      c = thumb.getContext("2d")!;
    const img = new ImageData(new Uint8ClampedArray(src.data), w, h);
    for (let i = 0; i < occupied.length; i++) {
      const a = mask.data[4 * i + 3];
      if (a < 128) continue;
      if (occupied[i]) overlap++;
      occupied[i] = 1;
      area++;
      if (i % w < 2 || i % w >= w - 2 || i < 2 * w || i >= (h - 2) * w)
        border++;
      img.data.set([250, 255, 255, 255], i * 4);
    }
    if (
      !area ||
      area !== p.n ||
      Number(((area * 100) / (w * h)).toFixed(2)) !== p.areaPercent
    )
      errors.push("面积不一致");
    if (overlap) errors.push("蒙版重叠");
    if (p.areaPercent < 0.5) warnings.push("区域偏小");
    if (p.areaPercent > 18 || border > Math.sqrt(area))
      warnings.push("检查背景");
    if (parts.slice(0, j).some((q) => delta(q.color, p.color) < 0.1))
      errors.push("同画近色");
    const game = new Game();
    for (const name of p.recipe) {
      const idx = pigments.indexOf(name);
      if (idx < 0) errors.push("未知颜料");
      else game.add(idx);
    }
    const value = game.mixed;
    if (
      !value ||
      value !== p.mixed ||
      score(p.color, value) !== p.score ||
      p.passed !== p.score >= 99
    )
      errors.push("配方复现失败");
    if (!p.passed) warnings.push("未到收藏线");
    c.putImageData(img, 0, 0);
    const z = Math.min(1, 280 / Math.max(w, h));
    const small = new OffscreenCanvas(
      Math.max(1, Math.round(w * z)),
      Math.max(1, Math.round(h * z)),
    );
    small.getContext("2d")!.drawImage(thumb, 0, 0, small.width, small.height);
    const image = await small.convertToBlob({
      type: "image/jpeg",
      quality: 0.82,
    });
    const preview =
      "data:image/jpeg;base64," +
      btoa(
        Array.from(new Uint8Array(await image.arrayBuffer()), (b) =>
          String.fromCharCode(b),
        ).join(""),
      );
    checks.push({ mask: p.mask, errors, warnings, overlap, preview });
  }
  return checks;
}
