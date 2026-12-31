import { brush, type Ctx, ink, milk, red } from "./brush.ts";
import type { Order } from "./mama.ts";
import { paintingCredit } from "./paintingCredits.ts";

type Hit = (
  x: number,
  y: number,
  w: number,
  h: number,
  action: (x: number, y: number) => void,
) => void;
const gold = "#e8bd72",
  paper = "#fff7e6";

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

// The image, touch target and lens all use this exact rectangle in screen
// coordinates. Keep the caption attached to the painting even for wide art.
export function originalLayout(
  art: { w: number; h: number },
  width: number,
  height: number,
  creditLines: number,
) {
  const available = height - 54 - 22 * creditLines;
  const scale = Math.min((width - 30) / art.w, (available - 30) / art.h);
  const w = art.w * scale,
    h = art.h * scale;
  const left = (width - w) / 2,
    top = (available - h) / 2;
  const bottom = top + h;
  return {
    left,
    top,
    w,
    h,
    scale,
    width,
    bottom,
    titleY: bottom + 22,
    canZoom: scale < 0.9 && available >= 200,
  };
}

type Original = ReturnType<typeof originalLayout>;
type Point = { x: number; y: number };

export function lensLayout(
  view: Original,
  point: Point,
  previousSide?: 1 | -1,
) {
  const { left, top, w, h, scale, width, bottom } = view;
  const clamp = (n: number, min: number, max: number) =>
    Math.max(min, Math.min(max, n));
  const x = clamp(point.x, left, left + w);
  const y = clamp(point.y, top, bottom);
  const magnification = Math.min(3.2, 1 / scale);
  // Place the lens along the longer axis. Keep the chosen side until the
  // circles would touch, so a small wobble cannot keep flipping the lens.
  const horizontal = width > bottom;
  const length = Math.max(width, bottom),
    pos = horizontal ? x : y;
  // Reserve the rim inset and the gap between the two circles on
  // both sides of the midpoint, including on short landscape screens.
  const inset = 8,
    gap = 22;
  const radius = Math.min(
    115,
    width * 0.26,
    bottom * 0.18,
    (length / 2 - inset - gap) / (2 + 1 / magnification),
  );
  const sample = radius / magnification;
  const margin = radius + inset;
  const clearance = margin + radius + sample + 8;
  const side =
    pos < clearance
      ? 1
      : pos > length - clearance
        ? -1
        : (previousSide ?? (pos < length / 2 ? 1 : -1));
  const offset = side * (radius + sample + gap);
  const cx = clamp(x + (horizontal ? offset : 0), margin, width - margin);
  const cy = clamp(y + (horizontal ? 0 : offset), margin, bottom - margin);

  // Clip only the portion outside the scan. Offset its destination by
  // the same amount so the touched pixel stays at the optical centre.
  const l = Math.max(left, x - sample),
    t = Math.max(top, y - sample);
  const sw = Math.min(left + w, x + sample) - l;
  const sh = Math.min(bottom, y + sample) - t;
  const source = [
    (l - left) / scale,
    (t - top) / scale,
    sw / scale,
    sh / scale,
  ] as const;
  const dest = [
    cx + (l - x) * magnification,
    cy + (t - y) * magnification,
    sw * magnification,
    sh * magnification,
  ] as const;
  return { x, y, sample, cx, cy, radius, side, source, dest };
}

export function paintingLens(
  c: Ctx,
  img: CanvasImageSource,
  view: Original,
  point: Point,
  previousSide?: 1 | -1,
) {
  const { oval } = brush(c);
  const { x, y, sample, cx, cy, radius, side, source, dest } = lensLayout(
    view,
    point,
    previousSide,
  );
  // Link the actual field of view to its enlargement without covering
  // the detail under the finger or drawing across the caption.
  c.save();
  c.beginPath();
  c.rect(0, 0, view.width, view.bottom + 6);
  c.clip();
  const angle = Math.atan2(cy - y, cx - x);
  c.beginPath();
  for (const sign of [-1, 1]) {
    const a = angle + sign * 0.68,
      b = angle - sign * 0.42;
    c.moveTo(x + sample * Math.cos(a), y + sample * Math.sin(a));
    c.lineTo(cx - radius * Math.cos(b), cy - radius * Math.sin(b));
  }
  c.strokeStyle = ink;
  c.lineWidth = 2.5;
  c.stroke();
  c.strokeStyle = gold;
  c.lineWidth = 1.3;
  c.stroke();
  oval(x, y, sample, sample, "", ink, 3);
  oval(x, y, sample, sample, "", milk, 1.6);
  c.restore();
  c.save();
  c.shadowColor = "#38111780";
  c.shadowBlur = 12;
  oval(cx, cy, radius + 4, radius + 4, ink, gold, 1.5);
  c.restore();
  c.save();
  oval(cx, cy, radius, radius, paper, milk, 2);
  c.clip();
  c.drawImage(img, ...source, ...dest);
  c.restore();
  return side;
}

// The importer and tests use the same opening crop as the player, including the credit line.
export function paintingLayout(art: Order, width: number, height: number) {
  const k = Math.min(width / 390, height / 565, 1.35);
  const w = Math.min(
    width - 26 * k,
    Math.max(360 * k, Math.min(745 * k, height * 1.25)),
  );
  const x = (width - w) / 2,
    y = 63 * k;
  const bottom = height - 12 * k,
    panel = bottom - 125 * k;
  const credit = paintingCredit(art.id);
  const top = y + (credit ? 65 : 42) * k,
    end = panel - 24 * k;
  const crop = framing(art, w - 36 * k, end - top);
  return { k, w, x, y, bottom, panel, credit, top, end, crop };
}

export function paintingFirst(
  c: Ctx,
  img: CanvasImageSource,
  art: Order,
  width: number,
  height: number,
  guided: boolean,
  caption: string,
  hit: Hit,
  actions: {
    banner: (x: number, y: number, k: number, original: number) => void;
    album: () => void;
    mix: () => void;
    back?: () => void;
    next?: () => void;
  },
) {
  const { box, oval, text, at, path } = brush(c),
    p = art.parts[0];
  const { k, w, x, y, bottom, panel, credit, top, end, crop } = paintingLayout(
    art,
    width,
    height,
  );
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
  const { sx, sy, sw, sh, scale } = crop;
  const iw = sw * scale,
    ih = sh * scale,
    left = mid - iw / 2,
    t = (top + end - ih) / 2;
  const space = (t - top) / k;
  const separate = space >= 28 ? credit?.collection : undefined;
  const detail = guided && separate;
  const titleY = y + (22 + 0.5 * space) * k;
  const titleSize = Math.min(
    (detail ? 23 : 18) * k,
    (w - 54 * k) / (title.length + 2),
  );
  text("《" + title + "》", mid, titleY, titleSize, milk, true, true);
  if (credit) {
    const line = separate ? credit.byline : credit.full;
    text(
      line,
      mid,
      titleY + (detail ? 29 : 23) * k,
      14 * k,
      gold,
      false,
      true,
      w - 30 * k,
    );
  }
  if (separate) {
    text(
      separate,
      mid,
      t + ih + ((space + 15) * k) / 2,
      14 * k,
      gold,
      false,
      true,
    );
  }
  if (detail) {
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
  const line = art.question;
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
  const row = panel + 54 * k;
  text(p.name, mid - 51 * k, row, 20 * k, red, true, true);
  oval(mid, row, 2 * k, 2 * k, red);
  text("点击调色", mid + 51 * k, row, 20 * k, red, true, true);
  box(x + 16 * k, panel + 74 * k, w - 32 * k, 1 * k, 0, "#d8bd8e");
  const tool = (center: number, label: string, fn: () => void) => {
    text(label, center, panel + 97 * k, 15 * k, ink, true, true);
    hit(center - 46 * k, panel + 76 * k, 92 * k, 43 * k, fn);
  };
  if (actions.back) tool(x + 58 * k, "回原题", actions.back);
  else if (actions.next) tool(x + 58 * k, "下一题", actions.next);
  else tool(x + 58 * k, guided ? "跳过教学" : "丹青谱", actions.album);
  const right = x + w - 58 * k;
  const hasReturn = actions.back || actions.next;
  text(
    caption,
    hasReturn ? mid : right,
    panel + 97 * k,
    14 * k,
    "#886135",
    true,
  );
  if (hasReturn) tool(right, "丹青谱", actions.album);
  // Hit testing takes the first match. Leave the existing controls above
  // this fallback so one tap anywhere else opens the same preset colour.
  hit(0, 0, width, height, actions.mix);
}
