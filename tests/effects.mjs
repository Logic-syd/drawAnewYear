import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const body = readFileSync("web/cloak-strokes/index.html");
  await page.route("**/*", (r) =>
    r.fulfill({ contentType: "text/html", body }),
  );
  await page.clock.install({ time: new Date(2026, 0, 1) });
  await page.clock.pauseAt(new Date(2026, 0, 1, 0, 1));
  const ready = () =>
    page.waitForFunction(
      () => {
        const c = document.querySelector("canvas");
        return (
          c.width === 390 &&
          c.getContext("2d").getImageData(63, 630, 1, 1).data[0] === 196
        );
      },
      null,
      { polling: 20, timeout: 3500 },
    );
  const tap = (x, y) => page.touchscreen.tap(x, y);
  const save = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem("nian.cloak.brush-window.v1")),
    );
  // Observe the actual badges drawn on the canvas, including while dragging.
  await page.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const { setTransform, fillText } = proto;
    proto.setTransform = function (...args) {
      if (this.canvas.isConnected) window.badges = {};
      return setTransform.apply(this, args);
    };
    proto.fillText = function (label, x, y, ...args) {
      if (this.canvas.isConnected && /^\d+$/.test(label)) {
        const point = this.getTransform().transformPoint({ x, y });
        const i = Math.round((point.x - 41) / 88) + (point.y > 650 ? 4 : 0);
        window.badges[i] = Number(label);
      }
      return fillText.call(this, label, x, y, ...args);
    };
  });
  const badges = () => page.evaluate(() => window.badges);
  // Exclude the question's target, artwork and buttons when comparing frames.
  const vermilion = [21, 576, 83, 84];
  const dish = [171, 464, 181, 86];
  async function frame(ms = 0, area = [144, 443, 226, 315]) {
    if (ms) await page.clock.fastForward(ms);
    return page.evaluate((area) => {
      const ctx = document.querySelector("canvas").getContext("2d");
      const pixels = ctx.getImageData(...area).data;
      return new Uint32Array(pixels.buffer).reduce(
        (a, v) => Math.imul(a ^ v, 16777619),
        2166136261,
      );
    }, area);
  }
  async function switchWithoutPainting(x, expected) {
    await tap(x, 630);
    // Check the start, end and settled state of the selection animation.
    for (const ms of [140, 180, 300]) {
      assert.equal(
        await frame(ms, dish),
        expected,
        "Selecting pigment changed the mixing dish",
      );
    }
  }
  await page.goto("http://localhost:7123/");
  await ready();
  const blank = await frame();
  const first = await save();
  await tap(63, 630);
  const selecting = await frame(140, vermilion);
  const still = await frame(480, vermilion);
  assert.notEqual(selecting, still, "Missing single-selection animation");
  // The initial selection may change the empty dish's instructions.
  const empty = await frame(0, dish);
  await switchWithoutPainting(150, empty);
  await switchWithoutPainting(63, empty);
  assert.deepEqual(await badges(), {});
  await tap(195, 800);
  assert.deepEqual(await save(), first, "Selecting alone enabled submission");
  assert.equal(await frame(500, vermilion), still);

  await tap(63, 630);
  await tap(150, 630);
  await tap(260, 510);
  await page.clock.runFor(500); // Let the real stroke's wet highlight settle.
  const painted = await frame(0, dish);
  assert.notEqual(painted, empty, "Touching the dish failed to add pigment");
  await switchWithoutPainting(325, painted);
  await switchWithoutPainting(63, painted);
  assert.deepEqual(await badges(), { 1: 1 });
  await tap(195, 800);
  const result = await save();
  assert.deepEqual(result.best[first.id].counts, [0, 1, 0, 0, 0, 0, 0, 0]);
  assert.notEqual(await frame(120), await frame(1100), "No score reveal");
  assert.deepEqual(await save(), result);
  assert.deepEqual(result.saved, []);

  await tap(85, 800);
  assert.deepEqual(await badges(), {});
  await tap(150, 630);
  await tap(240, 512);
  await tap(255, 512);
  await page.mouse.move(325, 630);
  await page.mouse.down();
  for (const x of [190, 338, 190, 338]) await page.mouse.move(x, 510);
  assert.deepEqual(await badges(), { 1: 2, 3: 1 });
  await page.mouse.up();
  await tap(63, 630);
  assert.deepEqual(await badges(), { 1: 2, 3: 1 });
  await tap(60, 800);
  assert.deepEqual(await badges(), {});
  for (const x of [85, 327]) {
    await tap(63, 630);
    await tap(260, 510);
    await tap(195, 800);
    await page.clock.fastForward(120);
    await tap(x, 800); // Retry or advance while the seal is landing.
    await ready();
    assert.equal((await save()).id === first.id, x === 85);
    assert.equal(await frame(1200), blank, "Stale animation after navigation");
  }
  // Let a gold seal finish without tapping the collection button.
  const { id } = await save();
  const recipe = JSON.parse(
    readFileSync("tests/stroke-candidates.json", "utf8"),
  ).find((entry) => entry.id === id);
  for (const i of recipe.taps) {
    await tap(63 + (i % 4) * 87, i < 4 ? 630 : 717);
    await tap(260, 510);
  }
  await tap(195, 800);
  const gold = await save();
  assert.equal(gold.best[id].rating, recipe.score);
  assert.deepEqual(gold.saved, []);
  assert.notEqual(
    await frame(520),
    await frame(700),
    "Missing gold seal effect",
  );
  assert.deepEqual(await save(), gold);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await ready();
  await tap(63, 630);
  assert.equal(await frame(140, vermilion), still);
  assert.equal(await frame(220, vermilion), still);
  assert.deepEqual(errors, []);
  console.log("Palette and score effects passed, including reduced motion.");
} finally {
  await browser.close();
}
