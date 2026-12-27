import { brush, type Ctx, ink, milk, red } from "./brush.ts";
import type { Order } from "./mama.ts";
import { onGarment } from "./garmentZones.ts";

type Hit = (
  x: number,
  y: number,
  w: number,
  h: number,
  action: (x: number, y: number) => void,
) => void;
const gold = "#e8bd72",
  paper = "#fff7e6";
export type Looking = { hint: boolean; missed: boolean };

// Expand the thumbnail's crop to show as much of the surrounding scene as
// the screen allows, without shrinking the requested figure.
export function framing(art: Order, w: number, h: number) {
  const [x, y, a, b] = art.focus,
    scale = Math.min(w / a, h / b);
  const sw = Math.min(art.w, w / scale),
    sh = Math.min(art.h, h / scale);
  const sx = Math.max(0, Math.min(art.w - sw, x + (a - sw) / 2));
  const sy = Math.max(0, Math.min(art.h - sh, y + (b - sh) / 2));
  return { sx, sy, sw, sh, scale };
}

export function paintingFirst(
  c: Ctx,
  img: CanvasImageSource,
  art: Order,
  width: number,
  height: number,
  looking: Looking,
  guided: boolean,
  caption: string,
  hit: Hit,
  actions: {
    banner: (x: number, y: number, k: number, original: number) => void;
    album: () => void;
    found: () => void;
    back?: () => void;
    next?: () => void;
  },
) {
  const { box, oval, text, at, path } = brush(c),
    p = art.parts[0];
  const k = Math.min(width / 390, height / 565, 1.35);
  const w = Math.min(
    width - 26 * k,
    Math.max(360 * k, Math.min(745 * k, height * 1.25)),
  );
  const x = (width - w) / 2,
    y = 63 * k;
  const bottom = height - 12 * k,
    panel = bottom - 125 * k;
  const top = y + 42 * k,
    end = panel - 24 * k;
  const title = art.title;
  const mid = width / 2;
  actions.banner(mid, 10 * k, k, 0.78);
  box(x, y, w, panel - y - 9 * k, 8 * k, "#123e3c", gold, 1.3 * k);
  box(
    x + 5 * k,
    y + 5 * k,
    w - 10 * k,
    panel - y - 19 * k,
    5 * k,
    "",
    "#ba9559",
    0.8 * k,
  );
  const { sx, sy, sw, sh, scale } = framing(art, w - 36 * k, end - top);
  const iw = sw * scale,
    ih = sh * scale,
    left = mid - iw / 2,
    t = (top + end - ih) / 2;
  const space = (t - top) / k;
  const detail = guided && space >= 43;
  const titleY = y + (23 + (detail ? 0.3 : 0.5) * space) * k;
  const titleSize = Math.min(
    (detail ? 23 : 18) * k,
    (w - 54 * k) / (title.length + 2),
  );
  text("《" + title + "》", mid, titleY, titleSize, milk, true, true);
  if (detail) {
    text("明 · 仇英", mid, titleY + 29 * k, 14 * k, gold, true, true);
    text(
      "台北故宫博物院藏 · 局部",
      mid,
      t + ih + ((space + 15) * k) / 2,
      14 * k,
      gold,
      false,
      true,
    );
    for (const dir of [-1, 1])
      at(mid + dir * 94 * k, titleY, k, () => {
        c.scale(dir, 1);
        path("M0 0 L6 -4 L12 0 L6 4Z M13 -0.5 L49 0 L13 0.5Z", gold);
      });
  }
  // Keep the frame outside the picture, including on very narrow screens.
  const sides = (w - iw) / 2;
  for (const dir of [-1, 1]) {
    const edge = mid + dir * (iw / 2 + sides / 2);
    if (sides > 40 * k)
      for (let yy = t + 23 * k; yy < t + ih - 11 * k; yy += 35 * k)
        at(edge, yy, k, () =>
          path(
            "M0 -12 L9 0 L0 12 L-9 0Z M0 -5 L4 0 L0 5 L-4 0Z",
            "",
            "#dfbd754f",
            1,
          ),
        );
  }
  box(left - 4 * k, t - 4 * k, iw + 8 * k, ih + 8 * k, 0, "#cfab71");
  c.drawImage(img, sx, sy, sw, sh, left, t, iw, ih);
  for (const yy of [t - 4 * k, t + ih + 4 * k]) {
    box(
      left - 9 * k,
      yy - 3 * k,
      iw + 18 * k,
      6 * k,
      1.5 * k,
      "#703321",
      "#ddb875",
      0.8 * k,
    );
    for (const u of [left - 9 * k, left + iw + 4 * k])
      box(u, yy - 4 * k, 5 * k, 8 * k, 1 * k, gold, "#503311", 1);
  }
  const px = left + (p.x + 0.5 - sx) * scale,
    py = t + (p.y + 0.5 - sy) * scale;
  const hint = looking.hint;
  if (hint) {
    oval(px, py, 14 * k, 14 * k, "", "#4b1f1077", 5 * k);
    oval(px, py, 14 * k, 14 * k, "", "#fffceb", 2.5 * k);
    oval(px, py, 20 * k, 20 * k, "", gold, 1.2 * k);
    const dir = px > mid ? -1 : 1;
    const cx = px + dir * 62 * k;
    at(cx, py, k, () => {
      box(-35, -16, 70, 32, 16, red, "#ffe6a5", 1.3);
      at(0, 0, 1, () => {
        c.scale(dir, 1);
        path("M-30 -6 L-41 0 L-30 6", red);
      });
      text("点这里", 0, 0, 15, milk, true, true);
    });
    hit(cx - 37 * k, py - 22 * k, 74 * k, 44 * k, actions.found);
  }
  hit(left, t, iw, ih, (u, v) => {
    const ax = sx + (u - left) / scale,
      ay = sy + (v - t) / scale;
    if (
      Math.hypot(u - px, v - py) <= Math.max(22, 23 * k) ||
      onGarment(art.id, ax / art.w, ay / art.h)
    )
      actions.found();
    else {
      looking.hint = true;
      looking.missed = true;
    }
  });
  const line = art.question;
  const main = looking.missed
    ? "再瞧瞧，点白圈里的" + p.name.slice(2)
    : guided
      ? "点一下画师对面的红衣裳"
      : "点一下画里的" + p.name;
  box(x, panel, w, bottom - panel, 10 * k, paper, gold, 1.5 * k);
  box(
    x + 5 * k,
    panel + 5 * k,
    w - 10 * k,
    bottom - panel - 10 * k,
    7 * k,
    "",
    "#cd9c59",
    0.8 * k,
  );
  text(
    "“" + line + "”",
    mid,
    panel + 24 * k,
    Math.min(16 * k, (w - 40 * k) / (line.length + 2)),
    ink,
    true,
    true,
  );
  text(main, mid, panel + 54 * k, 20 * k, red, true, true);
  box(x + 16 * k, panel + 74 * k, w - 32 * k, 1 * k, 0, "#d8bd8e");
  const tool = (center: number, label: string, fn: () => void) => {
    text(label, center, panel + 97 * k, 15 * k, ink, true, true);
    hit(center - 46 * k, panel + 76 * k, 92 * k, 43 * k, fn);
  };
  if (actions.back) tool(x + 58 * k, "回原题", actions.back);
  else if (actions.next) tool(x + 58 * k, "下一题", actions.next);
  else tool(x + 58 * k, guided ? "跳过教学" : "丹青谱", actions.album);
  text(caption, mid, panel + 97 * k, 14 * k, "#886135", true);
  if (hint)
    tool(
      x + w - 58 * k,
      actions.back || actions.next ? "丹青谱" : "收起提示",
      actions.back || actions.next
        ? actions.album
        : () => {
            looking.hint = false;
            looking.missed = false;
          },
    );
  else
    tool(x + w - 58 * k, "给个提示", () => {
      looking.hint = true;
    });
}
