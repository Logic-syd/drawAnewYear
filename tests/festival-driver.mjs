// Public touch targets only. Inspect the text painted in a frame; no API
// inside the game or direct changes to its state are needed for testing.
import assert from "node:assert/strict";
import { join } from "node:path";
import { pigments } from "../src/core.ts";
import { season, progressKey, notesKey, calendarKey } from "./season-deck.mjs";
import { decodeReport } from "../src/trial/records.ts";
export const key = progressKey,
  logKey = notesKey,
  dayKey = calendarKey;
export const ids = new Set(season.map((a) => a.id));
// M06 scores 98.9% here. One more stroke of ink reaches 99.4%.
export const near = [
  0,
  ...Array(5).fill(3),
  ...Array(5).fill(7),
  ...Array(11).fill(6),
  ...Array(5).fill(4),
];
export const recoveredCounts = [1, 0, 0, 5, 5, 0, 11, 6];
export const fixedDay = new Date(2026, 11, 30, 11, 42).getTime();

export function checkPainting(lines, garment) {
  assert(lines["点击调色"]);
  if (garment) assert(lines[garment], garment);
  for (const t of [
    "朱砂",
    "画中原色",
    "目标色",
    "给妈妈瞧瞧",
    "给个提示",
    "收起提示",
  ])
    assert(!lines[t], "看画时不应显示 " + t);
  assert(!Object.keys(lines).some((t) => /圈出来|点画取色|点一下/.test(t)));
}

// Use only controls visible to a player, including the shortcut from a
// fresh install to the first regular painting when storage is unavailable.
export async function openPalette({ p, seen, tap }, skipLesson = false) {
  if (skipLesson) await tap("跳过教学");
  await seen("点击调色");
  checkPainting(await p.evaluate(() => window.lines));
  await tap("点击调色");
  await seen("先选一种颜料");
  await seen("给妈妈瞧瞧");
}

export function drive(p, out, press, read) {
  const words = () => p.evaluate(() => window.lines);
  const seen = async (word) => {
    try {
      await p.waitForFunction((t) => !!window.lines?.[t], word, {
        timeout: 7800,
      });
    } catch {
      assert.fail(
        "未出现 " + word + "  ·  " + JSON.stringify(Object.keys(await words())),
      );
    }
  };
  const tap = async (t) => {
    await seen(t);
    const { x, y } = (await words())[t];
    await press(x, y);
  };
  const layout = async () => {
    const all = await words(),
      a = all["朱砂"],
      b = all["石青"];
    assert(a && b, "未找到小色碟 " + Object.keys(all).join(","));
    const k = (b.x - a.x) / 262.5;
    return { x: a.x + 197.25 * k, y: a.y - 161 * k, k };
  };
  const dip = async () => {
    const { x, y } = await layout();
    await press(x, y);
  };
  const paint = async (indices) => {
    const { x, y } = await layout();
    for (let i = 0; i < indices.length; i++) {
      if (indices[i] !== indices[i - 1]) await tap(pigments[indices[i]]);
      await press(x, y);
    }
  };
  const shot = (label) =>
    p.screenshot({ path: join(out, label + ".jpg"), quality: 90 });
  const bounds = async () => {
    const { width, height } = p.viewportSize();
    for (const [text, { x, y, w }] of Object.entries(await words())) {
      assert(
        x - w / 2 >= -1 && x + w / 2 <= width + 1 && y >= 0 && y <= height,
        "文字出界 " + text + JSON.stringify({ x, y, w, width, height }),
      );
    }
  };
  return {
    p,
    words,
    seen,
    tap,
    dip,
    layout,
    paint,
    shot,
    bounds,
    data: async () => JSON.parse(await read(key)),
    report: async () =>
      decodeReport(JSON.parse(await read(logKey)).report, ids),
    cal: async () => JSON.parse(await read(dayKey)),
  };
}

export async function captureLabels(p) {
  await p.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype,
      reset = proto.setTransform,
      paint = proto.fillText,
      draw = proto.drawImage;
    window.lines = {};
    proto.setTransform = function (...a) {
      if (this.canvas.isConnected) window.lines = {};
      return reset.apply(this, a);
    };
    proto.fillText = function (t, x, y, ...a) {
      if (this.canvas.isConnected) {
        const m = this.getTransform(),
          pt = m.transformPoint({ x, y });
        window.lines[t] = {
          x: pt.x / devicePixelRatio,
          y: pt.y / devicePixelRatio,
          w: Math.abs((this.measureText(t).width * m.a) / devicePixelRatio),
        };
      }
      return paint.call(this, t, x, y, ...a);
    };
    proto.drawImage = function (image, ...a) {
      if (
        this.canvas.isConnected &&
        image instanceof HTMLImageElement &&
        a.length === 8
      ) {
        window.painting = a;
        window.paintingSize = [image.naturalWidth, image.naturalHeight];
      }
      return draw.call(this, image, ...a);
    };
  });
}
