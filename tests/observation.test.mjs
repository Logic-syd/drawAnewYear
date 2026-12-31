import test from "node:test";
import assert from "node:assert/strict";
import { lensLayout, originalLayout } from "../src/observation.ts";
import { lesson } from "../src/guide.ts";
import { friends } from "../cloak/friends50.mjs";
import { season } from "../cloak/season.mjs";

const orchid = friends.find((art) => art.id === "N09");
function near(a, b) {
  assert(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
}

test("美人兰花图 · 标题跟随画底，取景圈覆盖镜内全部细节", () => {
  const view = originalLayout(orchid, 392, 674, 1);
  near(view.titleY - view.bottom, 22);
  const lens = lensLayout(view, { x: 204, y: 160 });
  const [u, v, w, h] = lens.source;
  near(view.left + (u + w / 2) * view.scale, 204);
  near(view.top + (v + h / 2) * view.scale, 160);
  near(lens.sample, (w * view.scale) / 2);
  near(lens.sample, (h * view.scale) / 2);
  // A small wobble across the previous flip threshold must not move
  // the lens to the other side of the finger.
  const a = lensLayout(view, { x: 204, y: 263 }, lens.side);
  const b = lensLayout(view, { x: 204, y: 265 }, a.side);
  assert(Math.abs(a.cy - b.cy) <= 2.01);
});

test("原画 · 不同长宽比与题库的四角、四边及画外拖动，取样点始终在镜心", () => {
  for (const art of [lesson, ...friends, ...season]) {
    for (const [width, height] of [
      [320, 568],
      [392, 674],
      [430, 932],
      [568, 320],
      [900, 520],
      [1200, 820],
    ]) {
      for (const lines of [1, 2]) {
        const view = originalLayout(art, width, height, lines);
        const { left, top, w, h, bottom, scale, titleY } = view;
        assert(titleY > bottom && titleY + 22 * lines + 20 < height);
        if (!view.canZoom) continue;
        for (const u of [-0.1, 0, 0.5, 1, 1.1])
          for (const v of [-0.1, 0, 0.5, 1, 1.1]) {
            const point = { x: left + u * w, y: top + v * h };
            const { x, y, cx, cy, radius, sample, source, dest } = lensLayout(
              view,
              point,
            );
            const [sx, sy, sw, sh] = source,
              [dx, dy, dw, dh] = dest;
            assert(sx >= 0 && sy >= 0 && sw > 0 && sh > 0);
            assert(sx + sw <= art.w + 1e-6 && sy + sh <= art.h + 1e-6);
            assert(
              cx - radius > 0 &&
                cy - radius > 0 &&
                cx + radius < width &&
                cy + radius < bottom,
            );
            assert(Math.hypot(x - cx, y - cy) > sample + radius);
            const px = Math.min(1, Math.max(0, u)) * art.w;
            const py = Math.min(1, Math.max(0, v)) * art.h;
            near(x, left + px * scale);
            near(y, top + py * scale);
            near(dx + ((px - sx) * dw) / sw, cx);
            near(dy + ((py - sy) * dh) / sh, cy);
            near(((sample / scale) * dw) / sw, radius);
            near(((sample / scale) * dh) / sh, radius);
          }
      }
    }
  }
});
