import type { Order } from "../mama.ts";
import type { Recipe } from "../core.ts";
import { brush, type Ctx } from "../brush.ts";
import { drawPiece } from "../cloak.ts";

// The renderer never receives the recipe weights, personal data or the diary.
export type Card = {
  art: Order;
  dye: Pick<Recipe, "color" | "rating">;
  line: string;
  picture?: CanvasImageSource;
};
export type Cover = Pick<Card, "art" | "picture"> & Partial<Pick<Card, "dye">>;
export type Modules = boolean[][];
export type ShareTools = {
  inviteLabel: string;
  invite: (card: Card) => Promise<string>;
  save: (card: Card) => Promise<string>;
  copy?: (card: Card) => Promise<string>;
  matrix?: (card: Card) => Modules;
};
const dark = "#123f3c",
  paper = "#fff7e4",
  red = "#ab231d",
  bronze = "#865329",
  gold = "#e2bb79",
  light = "#ffdf9a";
export function blossom(c: Ctx, x: number, y: number, r: number, fill: string) {
  const { at, oval } = brush(c);
  at(x, y, r / 8, () => {
    for (let i = 0; i < 5; i++)
      at(0, 0, 1, () => oval(0, -4, 3.55, 4, fill), (i * 2 * Math.PI) / 5);
    oval(0, 0, 1.8, 1.8, "#fbd596");
  });
}
export function seal(
  c: Ctx,
  x: number,
  y: number,
  words: string,
  size = 1,
  fill = red,
) {
  const { at, box, text } = brush(c);
  at(
    x,
    y,
    size,
    () => {
      box(-20, -20, 40, 40, 4, fill, fill, 1);
      box(-17.8, -17.8, 35.6, 35.6, 3, "", "#fff1d2", 0.9);
      if (words.length === 1) text(words, 0, 0, 26, paper, true, true);
      else
        [...words]
          .slice(0, 4)
          .forEach((s, i) =>
            text(
              s,
              (i % 2 ? 1 : -1) * 8,
              i < 2 ? -8 : 8,
              14,
              paper,
              true,
              true,
            ),
          );
    },
    -0.105,
  );
}
function corners(c: Ctx, W: number, H: number, line: string) {
  const { at, path, box } = brush(c);
  box(6, 6, W - 12, H - 12, 7, "", line, 1.1);
  box(10, 10, W - 20, H - 20, 4, "", line, 0.6);
  for (const x of [10, W - 10])
    for (const y of [10, H - 10])
      at(x, y, 1, () => {
        c.scale(x === 10 ? 1 : -1, y === 10 ? 1 : -1);
        path("M0 19 L8 19 L8 8 L19 8 L19 0 M0 12 L13 12 L13 0", "", line, 1.1);
      });
}
function tableau(c: Ctx, card: Cover) {
  const { at, path, box, oval, text } = brush(c);
  const { art, dye, picture } = card;
  const hasPic = !!picture;
  const cx = hasPic ? 247 : 180;
  const grd = c.createLinearGradient(0, 0, 350, 240);
  grd.addColorStop(0, "#0f3939");
  grd.addColorStop(1, "#1b5248");
  c.fillStyle = grd;
  c.fillRect(0, 0, 360, 236);
  for (let i = 0; i < 28; i++) {
    const x = (43 * i + 31) % 350,
      y = (i * 127 + 13) % 220;
    oval(x, y, i % 3 ? 0.7 : 1.6, 0.65, "#f1cb8566");
  }
  at(cx, 118, 1, () => {
    oval(0, 0, 88, 88, "#35645a", "#c19c60", 0.8);
    oval(0, 0, 84, 84, "", "#ebd79477", 0.5);
    for (const a of [-1, 1])
      at(61 * a, a * 62, 0.58, () =>
        path(
          "M-50 8 L32 8 Q48 8 41 -1 Q36 -7 33 -1 Q31 4 38 1 M-42 -2 L-28 -2 Q-39 -19 -20 -21 Q-22 -35 -3 -32 Q12 -31 14 -13 Q26 -16 29 -6 M-58 17 L13 17",
          "",
          "#efd192aa",
          2,
        ),
      );
    at(0, -105, 0.94, () =>
      drawPiece(c, art.piece ?? art.id, dye?.color ?? "#fffdfa"),
    );
  });
  if (picture) {
    const [sx, sy, sw, sh] = art.focus;
    const iw = Math.min(116, (188 * sw) / sh),
      ih = (iw * sh) / sw;
    const left = 87 - iw / 2,
      top = 118 - ih / 2;
    box(left - 5, top - 5, iw + 10, ih + 10, 1, "#b58d50", "#f2ca84", 0.9);
    c.drawImage(picture, sx, sy, sw, sh, left, top, iw, ih);
    const part = art.parts[0];
    const px = left + ((part.x + 0.5 - sx) * iw) / sw,
      py = top + ((part.y + 0.5 - sy) * ih) / sh;
    oval(px, py, 6, 6, "", "#1b1009a0", 2.4);
    oval(px, py, 6, 6, "", "#fff9df", 1.3);
    for (const yy of [top - 4, top + ih + 4]) {
      box(left - 11, yy - 3, iw + 22, 6, 2, "#73371f", gold, 0.7);
      for (const xx of [left - 11, left + iw + 6])
        box(xx, yy - 4, 5, 8, 1, "#ebb771", "#5b281e", 0.9);
    }
  } else {
    for (const [x, words] of [
      [46, "画中寻色"],
      [314, "为娘添衣"],
    ] as const) {
      for (const [i, t] of [...words].entries())
        text(t, x, 80 + 25 * i, 16, light, true, true);
    }
  }
}
function colors(c: Ctx, card: Card, y: number) {
  const { box, text } = brush(c);
  for (const [x, t, label] of [
    [48, card.art.parts[0].color, "画中原色"],
    [188, card.dye.color, "我调的色"],
  ] as const) {
    box(x, y, 124, 21, 5, t, "#92683e66", 0.7);
    text(label, x + 62, y + 32, 11.5, bronze, true, true);
  }
}
export function drawCode(
  c: Ctx,
  qr: Modules,
  x: number,
  y: number,
  size: number,
) {
  const span = qr.length + 8,
    u = size / span;
  const edge = (n: number) => Math.round(n * u * 3) / 3;
  c.fillStyle = "#ffffff";
  c.fillRect(x, y, size, size);
  c.fillStyle = "#0a2b29";
  for (let j = 0; j < qr.length; j++)
    for (let i = 0; i < qr.length; i++)
      if (qr[j][i]) {
        const left = edge(i + 4),
          top = edge(j + 4);
        c.fillRect(x + left, y + top, edge(i + 5) - left, edge(j + 5) - top);
      }
}
// Full-height keepsake. Width 360, height 530. Use 3x pixels on export.
export function poster(c: Ctx, card: Card, code?: Modules) {
  const { at, box, path, text } = brush(c);
  const { art, dye, line } = card;
  c.save();
  box(0, 0, 360, 530, 0, paper);
  box(0, 0, 360, 279, 0, dark);
  at(0, 43, 1, () => tableau(c, card));
  at(113, 9, 0.48, () => path(TITLE, light));
  blossom(c, 91, 23, 5, "#db4b32");
  blossom(c, 270, 23, 5, "#db4b32");
  box(0, 277, 360, 3, 0, gold);
  box(87, 261, 186, 32, 16, red, "#efc581", 1.3);
  text("妈妈的新衣　·　" + art.parts[0].name, 180, 277, 14, paper, true, true);
  const source = "《" + art.title + "》";
  text(source, 180, 307, Math.min(14, 266 / source.length), bronze, true, true);
  const rating = dye.rating.toFixed(1) + "%";
  text(rating, 176, 337, 36, red, true, true);
  seal(c, 287, 335, dye.rating >= 99 ? "妙手丹青" : "妈妈已阅", 0.85);
  text(line, 180, 367, Math.min(14, 308 / line.length), dark, true, true);
  colors(c, card, 382);
  path(code ? "M29 435 L226 435" : "M29 435 L331 435", "", "#dab982", 0.7);
  const x = code ? 128 : 180;
  text("这一抹中国色，换你来调！", x, 461, 15, red, true, true);
  text(
    code ? "长按识别，试试同一幅画" : "画个中国年　·　好友比色",
    x,
    488,
    12,
    bronze,
    false,
    true,
  );
  // On the public site a module occupies six pixels at full resolution and
  // three after a messaging client downsamples the card to half size.
  if (code) {
    const size = Math.min(90, (code.length + 8) * 2);
    drawCode(c, code, 285 - size / 2, 469 - size / 2, size);
  } else {
    blossom(c, 41, 481, 7, red);
    blossom(c, 319, 481, 7, red);
  }
  corners(c, 360, 530, gold);
  c.restore();
}
// WeChat reads this as a landscape 5:4 message preview, never a phone screenshot.
export function messageCard(c: Ctx, card: Cover) {
  const { at, box, text } = brush(c);
  c.save();
  box(0, 0, 360, 288, 0, paper);
  tableau(c, card);
  box(0, 231, 360, 3, 0, gold);
  text(card.art.parts[0].name, 94, 255, 20, dark, true, true);
  if (card.dye) {
    text(card.dye.rating.toFixed(1) + "%", 225, 255, 27, red, true, true);
    seal(c, 308, 253, card.dye.rating >= 99 ? "妙手丹青" : "妈妈已阅", 0.78);
  } else {
    text("换你来调", 222, 255, 18, red, true, true);
    seal(c, 308, 253, "新春添衣", 0.78);
  }
  corners(c, 360, 288, gold);
  c.restore();
}
