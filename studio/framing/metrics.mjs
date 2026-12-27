import { contains } from "../portrait/checks.mjs";
import { read } from "../portrait/cache.mjs";

export const protocol = read(
  new URL("../../tests/framing/protocol.json", import.meta.url),
);
const limits = protocol.minimums;

// Virtual coordinates of the actual portrait layout, not physical DPR pixels.
// See src/ui.ts (scroll) and src/cloak.ts (displayOrder).
export function screen(width, height) {
  const k = Math.min((width - 36) / 350, (height - 12) / 790, 1.17);
  const heightInDesignUnits = Math.min(height / k - 519, 420);
  return {
    k,
    w: 137,
    h: heightInDesignUnits - (heightInDesignUnits > 410 ? 78 : 39) - 31 - 13,
  };
}
export const screens = protocol.phones.map(([w, h]) => screen(w, h));
const scale = ([, , w, h], frame) => Math.min(frame.w / w, frame.h / h);
export function validFocus([W, H], f) {
  return (
    Array.isArray(f) &&
    f.length === 4 &&
    f.every(Number.isSafeInteger) &&
    f[0] >= 0 &&
    f[1] >= 0 &&
    f[2] > 0 &&
    f[3] > 0 &&
    f[0] + f[2] <= W &&
    f[1] + f[3] <= H
  );
}
export function ringMargin(size, focus, sample, frame) {
  if (
    !validFocus(size, focus) ||
    !Array.isArray(sample) ||
    sample.length !== 2 ||
    !sample.every(Number.isSafeInteger)
  )
    return -Infinity;
  const [x, y, w, h] = focus;
  const u = sample[0] + 0.5 - x,
    v = sample[1] + 0.5 - y;
  return Math.min(u, v, w - u, h - v) * scale(focus, frame);
}

// Count a union once, including shadows and patterns. A fixed grid on the
// *original* avoids score inflation from resampling each proposed crop.
const grids = new WeakMap();
function area(size, focus, polygons) {
  let grid = grids.get(polygons);
  const side = 300;
  if (!grid) {
    grid = [];
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const u = (i + 0.5) / side,
          v = (j + 0.5) / side;
        if (contains(polygons, 1000 * u, 1000 * v)) grid.push([u, v]);
      }
    grids.set(polygons, grid);
  }
  const [x, y, w, h] = focus;
  const [W, H] = size;
  let kept = 0;
  for (const [a, b] of grid) {
    if (a * W >= x && a * W < x + w && b * H >= y && b * H < y + h) kept++;
  }
  const unit = (W * H) / side ** 2;
  return { visible: kept * unit, full: grid.length * unit };
}
export function protectedFace([W, H], [x, y, w, h], face) {
  const u = (W * face[0]) / 1000,
    v = (H * face[1]) / 1000;
  // Do not demand extra paper beyond an original edge.
  return (
    x <= Math.max(0, u - limits.faceSide * w) &&
    y <= Math.max(0, v - limits.faceAbove * h) &&
    x + w >= Math.min(W, u + limits.faceSide * w) &&
    y + h >= Math.min(H, v + limits.faceSide * h)
  );
}
export function measure(size, focus, polygons, face, cue) {
  if (!validFocus(size, focus)) return { pass: false, errors: ["取景越界"] };
  const { visible, full } = area(size, focus, polygons);
  const retained = full ? visible / full : 0;
  const [x, y, w, h] = focus;
  const fraction = visible / (w * h);
  const actual = screens.map((f) => visible * scale(focus, f) ** 2);
  const pixels = Math.min(...actual);
  const whole = [0, 0, ...size];
  const gain = full
    ? Math.min(
        ...screens.map((f, i) => actual[i] / (full * scale(whole, f) ** 2)),
      )
    : 0;
  const errors = [];
  if (!protectedFace(size, focus, face)) errors.push("脸部余量不足");
  if (retained < limits.retained) errors.push("裁掉过多衣物");
  if (fraction < limits.areaFraction) errors.push("衣物占比小");
  if (pixels < limits.designPixels) errors.push("小屏衣物面积不足");
  if (cue) {
    const u = (cue[0] * size[0]) / 1000,
      v = (cue[1] * size[1]) / 1000;
    if (u < x || u >= x + w || v < y || v >= y + h) errors.push("丢失头部线索");
    if (gain < limits.smallGain) errors.push("小人物放大不足");
  }
  return { pass: !errors.length, errors, retained, fraction, pixels, gain };
}
