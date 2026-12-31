import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyColour, medianHex } from "../studio/screening/colour.ts";
import { eligible } from "../src/core.ts";
import { recommended } from "../studio/fabric/select.ts";
const deck = JSON.parse(
  readFileSync(new URL("./screening/mama50/selection.json", import.meta.url)),
);
const original = deck.find((t) => t.card.id === "L25");
const base = original.card.parts[0].color;
const color = "#A25340";
const pixel = (c) => [...Buffer.from(c.slice(1), "hex"), 255];
const clear = { near: 0.6, screens: [1, 1, 1, 1] },
  warn = { near: 1, screens: [1, 1, 1, 3] };
function example() {
  const width = 210,
    height = 210;
  const data = new Uint8ClampedArray(width * height * 4);
  const put = (x, y, c) => data.set(pixel(c), 4 * (x + y * width));
  put(105, 105, base);
  put(108, 105, color);
  const p = {
    color: base,
    passed: true,
    sample: [105, 105],
    recipe: original.recipe,
    garment: { owner: 1, pixels: 20000 },
    fabric: { rank: 1, reasons: [] },
    frame: {
      owner: 1,
      file: "0001/image.png",
      focus: [10, 10, 180, 180],
      localSample: [95, 95],
    },
  };
  return { src: { data, width, height }, p, put };
}
const ours = () => true;
test("取实际圈内中位数，不读圆外白边、透明像素或孤立高光", () => {
  const { src, put } = example();
  for (let i = 100; i < 111; i++)
    for (let j = 100; j < 111; j++)
      put(i, j, Math.hypot(i - 105, j - 105) > 3 ? "#FFFFFF" : color);
  put(105, 105, "#FFFFFF");
  assert.equal(medianHex(src, 105.5, 105.5, 3), color);
});
test("正常题不动，复核线等于 3 就检查同一件衣服的新位置", () => {
  const { src, p } = example(),
    prev = structuredClone(p);
  const ok = verifyColour(src, p, () => clear, ours);
  assert.deepEqual(ok.sample, p.sample);
  assert.equal(ok.web.status, "stable");
  const moved = verifyColour(src, p, (x) => (x === 108 ? clear : warn), ours);
  assert.deepEqual(moved.sample, [108, 105]);
  assert.deepEqual(moved.frame.localSample, [98, 95]);
  assert.equal(moved.color, color);
  assert.equal(moved.web.status, "moved");
  assert.equal(moved.web.engine, "0.2");
  assert.deepEqual(moved.web.previous.sample, p.sample);
  assert.equal(eligible(moved.score), true);
  assert.deepEqual(p, prev);
});
test("禁止跨人物、跨衣片、用孤立暗点、或只修好一个屏幕", () => {
  for (const [owns, probe] of [
    [(x) => x < 107, () => clear],
    [(x) => x !== 111, () => clear],
    [ours, () => ({ ...clear, near: 3.1 })],
    [ours, () => warn],
  ]) {
    const { src, p, put } = example();
    put(102, 105, "#402141");
    const kept = verifyColour(
      src,
      p,
      (x) => (x === 105 ? warn : probe()),
      owns,
    );
    assert.deepEqual(kept.sample, p.sample);
    assert.equal(kept.web.status, "review");
    assert.deepEqual(kept.fabric.reasons, []);
  }
});
test("配方过早达标、标注像素错误均不能推荐，原有暂缓不会被擦掉", () => {
  const { src, p, put } = example();
  const mismatch = verifyColour(
    src,
    { ...p, color: "#112233" },
    () => clear,
    ours,
  );
  assert(!recommended(mismatch));
  assert(!mismatch.passed);
  put(105, 105, "#C42718");
  const quick = verifyColour(
    src,
    { ...p, color: "#C42718" },
    () => clear,
    ours,
  );
  assert(!quick.passed);
  assert(!recommended(quick));
  const held = example();
  held.p.fabric.reasons = ["衣料证据不足"];
  assert(!recommended(verifyColour(held.src, held.p, () => clear, ours)));
});
