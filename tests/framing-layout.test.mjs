import { test } from "node:test";
import assert from "node:assert/strict";
import { displayOrder } from "../src/cloak.ts";
import { ringMargin, screen } from "../studio/framing/metrics.mjs";

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} ≠ ${b}`);

// Capture the image and its two marker strokes in logical screen pixels.
// brush.oval builds the path under a transform, then restores it before stroke().
function recorder() {
  const stack = [],
    rings = [];
  let tx = 0,
    ty = 0,
    sx = 1,
    sy = 1,
    arc;
  const ctx = {
    rings,
    save() {
      stack.push([tx, ty, sx, sy]);
    },
    restore() {
      [tx, ty, sx, sy] = stack.pop();
    },
    translate(x, y) {
      tx += sx * x;
      ty += sy * y;
    },
    scale(x, y) {
      sx *= x;
      sy *= y;
    },
    rotate(a) {
      if (rings.length < 2) assert.equal(a, 0);
    },
    drawImage(_, x, y, w, h, dx, dy, dw, dh) {
      this.crop = [x, y, w, h];
      this.image = [tx + dx * sx, ty + dy * sy, dw * sx, dh * sy];
    },
    beginPath() {
      arc = null;
    },
    arc(x, y, r) {
      arc = [tx + sx * x, ty + sy * y, r * sx, r * sy];
    },
    stroke() {
      if (ctx.image && arc && rings.length < 2)
        rings.push([...arc, this.lineWidth * sx]);
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
  };
  return new Proxy(ctx, { get: (o, key) => o[key] ?? (() => {}) });
}

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [390, 844],
  [360, 960],
]) {
  test(`取景 · ${width}×${height} 的画面和白圈与游戏实绘一致`, () => {
    // src/ui.ts supplies the outer panel. Leave header/footroom and image
    // fitting entirely to displayOrder, including the tall-screen title.
    const k = Math.min((width - 36) / 350, (height - 12) / 790, 1.17);
    const panel = Math.min(height - 519 * k, 420 * k);
    const frame = screen(width, height);
    near(frame.k, k);
    const size = [900, 1440];
    for (const [focus, sample] of [
      [
        [0, 0, ...size],
        [449, 719],
      ],
      [
        [220, 118, 355, 1180],
        [230, 519],
      ],
      [
        [220, 118, 355, 1180],
        [451, 121],
      ],
      [
        [170, 210, 666, 347],
        [835, 411],
      ],
      [
        [170, 210, 666, 347],
        [457, 549],
      ],
    ]) {
      const [x, y] = sample;
      const order = { id: "cloak", focus, parts: [{ name: "朱红披风", x, y }] };
      const ctx = recorder();
      displayOrder(ctx, {}, order, 16, 65, 350 * k, panel, null, "取景");
      assert.deepEqual(ctx.crop, focus);
      const [left, top, w, h] = ctx.image;
      const [u, v, sw, sh] = focus;
      const s = Math.min(frame.w / sw, frame.h / sh) * frame.k;
      near(w, s * sw);
      near(h, s * sh);
      assert.equal(ctx.rings.length, 2);
      for (const [cx, cy, rx, ry] of ctx.rings) {
        near(rx, 8 * k);
        near(ry, 8 * k);
        near(cx - left, (x + 0.5 - u) * s);
        near(cy - top, (y + 0.5 - v) * s);
        const margin = Math.min(
          cx - left,
          left + w - cx,
          cy - top,
          top + h - cy,
        );
        near(ringMargin(size, focus, sample, frame), margin / k);
      }
      const outer = Math.max(
        ...ctx.rings.map(([, , r, , line]) => r + line / 2),
      );
      near(outer, 9.5 * k);
    }
  });
}
