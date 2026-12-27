import { lab } from "../src/core.ts";
import { hex } from "./analyze.ts";

// Same width limit and marker radius as displayOrder. Height varies by phone.
export const frame = { width: 137, height: 210, radius: 8 };
export type Visibility = {
  areaPercent: number;
  pixels: number;
  centerPercent: number;
  background: boolean;
  contrast: number;
};
export const visibilityLimits = {
  minPixels: 360,
  minArea: 3,
  minCenter: 50,
  minContrast: 0.05,
};
export function prominent(v: Visibility) {
  const { minPixels, minArea, minCenter, minContrast } = visibilityLimits;
  return (
    !v.background &&
    v.pixels >= minPixels &&
    v.areaPercent >= minArea &&
    v.centerPercent >= minCenter &&
    v.contrast >= minContrast
  );
}

// Only the visibility estimate uses the small viewing grid. The answer is
// always read at the original sample, never averaged or taken from this grid.
export function phoneView(
  src: ImageData,
  crop = [0, 0, src.width, src.height],
) {
  const [x0, y0, w, h] = crop;
  if (
    x0 < 0 ||
    y0 < 0 ||
    w < 1 ||
    h < 1 ||
    x0 + w > src.width ||
    y0 + h > src.height
  )
    throw Error("取景超出底图");
  const scale = Math.min(frame.width / w, frame.height / h),
    W = Math.max(1, Math.round(w * scale)),
    H = Math.max(1, Math.round(h * scale)),
    n = W * H;
  const pixels = Array.from({ length: n }, (_, i) => {
    const v = [0, 0, 0];
    for (const dy of [0.25, 0.75])
      for (const dx of [0.25, 0.75]) {
        const x = x0 + Math.floor((((i % W) + dx) * w) / W);
        const y = y0 + Math.floor(((Math.floor(i / W) + dy) * h) / H);
        const c = lab(hex(src.data, 4 * (x + y * src.width)));
        for (let k = 0; k < 3; k++) v[k] += c[k] / 4;
      }
    return v;
  });
  const meanA = pixels.reduce((sum, c) => sum + c[1], 0) / n;
  const meanB = pixels.reduce((sum, c) => sum + c[2], 0) / n;
  const queue = new Int32Array(n);
  const offsets = [-1, 1, -2, 2, -W, W, -2 * W, 2 * W];
  return (tone: number[]) => {
    const [l, a, b] = tone;
    const tolerance = Math.min(0.055, 0.036 + Math.hypot(a, b) * 0.21);
    const contrast = Math.hypot(a - meanA, b - meanB);
    const labels = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const t = pixels[i];
      if (
        0.28 * (t[0] - l) ** 2 + (t[1] - a) ** 2 + (t[2] - b) ** 2 <=
        tolerance ** 2
      )
        labels[i] = -1;
    }
    const empty = { areaPercent: 0, pixels: 0, background: false, contrast };
    const patches = [empty];
    // Skip one dark fold or fine outline without counting it as dyed area.
    for (let i = 0; i < n; i++) {
      if (labels[i] !== -1) continue;
      const id = patches.length;
      let count = 1,
        edge = 0;
      labels[i] = id;
      queue[0] = i;
      for (let j = 0; j < count; j++) {
        const p = queue[j],
          x = p % W;
        if (!x || x === W - 1 || p < W || p >= n - W) edge++;
        for (const offset of offsets) {
          const q = p + offset;
          if (
            labels[q] !== -1 ||
            (offset % W !== 0 && Math.floor(q / W) !== Math.floor(p / W))
          )
            continue;
          labels[q] = id;
          queue[count++] = q;
        }
      }
      patches.push({
        areaPercent: Math.floor((10000 * count) / n) / 100,
        contrast,
        pixels: count,
        background: count > n * 0.45 || edge > (W + H) * 0.19,
      });
    }
    return ([x, y]: number[]): Visibility => {
      const u = Math.floor(((x + 0.5 - x0) * W) / w),
        v = Math.floor(((y + 0.5 - y0) * H) / h);
      if (u < 0 || u >= W || v < 0 || v >= H)
        return { ...empty, centerPercent: 0 };
      const id = labels[u + v * W];
      if (!id) return { ...empty, centerPercent: 0 };
      const r = frame.radius;
      let inside = 0;
      for (let j = Math.max(0, v - r); j <= Math.min(v + r, H - 1); j++)
        for (let i = Math.max(0, u - r); i <= Math.min(u + r, W - 1); i++)
          if (labels[i + j * W] === id) inside++;
      return {
        ...patches[id],
        centerPercent: Math.floor((100 * inside) / (2 * r + 1) ** 2),
      };
    };
  };
}
