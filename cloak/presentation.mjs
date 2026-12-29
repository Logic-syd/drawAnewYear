import assert from "node:assert/strict";
import { notes } from "./painting-notes.mjs";

// Read the native dimensions from our packaged baseline/progressive JPEGs.
// The same image is used by the browser, share cards and WeChat. No image
// decoder or second, manually synchronised coordinate table in the game.
export function jpegSize(jpg) {
  assert.equal(jpg.readUInt16BE(0), 0xffd8);
  for (let i = 2; i + 4 <= jpg.length;) {
    assert.equal(jpg[i++], 0xff);
    while (jpg[i] === 0xff) i++;
    const marker = jpg[i++];
    if (marker === 0xda || marker === 0xd9) break;
    const length = jpg.readUInt16BE(i);
    assert(length >= 2 && i + length <= jpg.length);
    if (marker === 0xc0 || marker === 0xc2) {
      assert(length >= 8);
      return [jpg.readUInt16BE(i + 5), jpg.readUInt16BE(i + 3)];
    }
    i += length;
  }
  throw Error("显示图缺少 JPEG 尺寸");
}

// Studio coordinates belong to its analysis image. Map rectangle edges and
// pixel centres separately, once at build time. Never resample a target colour.
export function displayCard(card, jpg) {
  const [w, h] = jpegSize(jpg);
  const sx = w / card.w,
    sy = h / card.h;
  assert(w >= card.w && h >= card.h && Math.abs(sx / sy - 1) < 0.003, card.id);
  const [x, y, width, height] = card.focus;
  const left = Math.round(x * sx),
    top = Math.round(y * sy);
  const centre = (n, scale) => Math.floor((n + 0.5) * scale);
  const note = notes[card.id];
  assert(note, "缺少看画介绍 " + card.id);
  return {
    ...card,
    w,
    h,
    note,
    focus: [
      left,
      top,
      Math.round((x + width) * sx) - left,
      Math.round((y + height) * sy) - top,
    ],
    parts: card.parts.map((p) => ({
      ...p,
      x: centre(p.x, sx),
      y: centre(p.y, sy),
      sample: [centre(p.sample[0], sx), centre(p.sample[1], sy)],
      r: Math.round(p.r * Math.min(sx, sy)),
    })),
  };
}
