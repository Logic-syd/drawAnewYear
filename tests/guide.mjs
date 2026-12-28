// Play through the first order using only the on-screen labels and gestures.
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { checkPainting, drive } from "./festival-driver.mjs";
import { rootDir, progressKey, season } from "./season-deck.mjs";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const out = rootDir + "/guide";
mkdirSync(out, { recursive: true });
const errors = [];
async function play(width, height, swipe) {
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1.5,
    hasTouch: true,
    isMobile: true,
    reducedMotion: swipe ? "no-preference" : "reduce",
  });
  const base = "https://guide.test/";
  p.on("pageerror", (err) => errors.push(err.message));
  await p.route("**/*", (route) => {
    const part = route.request().url().slice(base.length) || "index.html";
    assert(/^(index\.html|silk\/[A-Z]\d\d-[a-f0-9]+\.jpg)$/.test(part));
    return route.fulfill({
      body: readFileSync(rootDir + "/site/" + part),
      contentType: part.endsWith(".jpg") ? "image/jpeg" : "text/html",
    });
  });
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
      )
        window.painting = a;
      return draw.call(this, image, ...a);
    };
  });
  const press = (x, y) => p.touchscreen.tap(x, y);
  const read = (k) => p.evaluate((k) => localStorage.getItem(k), k);
  const { tap, seen, words, data, layout, bounds, dip } = drive(
    p,
    out,
    press,
    read,
  );
  const snap = async (n) => {
    await bounds();
    await p.screenshot({
      path: out + "/" + width + "-" + n + ".png",
      scale: "css",
    });
  };
  await p.goto(base);
  await seen("点击调色");
  await seen(
    width === 390 ? "明 · 仇英" : "明 · 仇英 · 台北故宫博物院藏 · 局部",
  );
  checkPainting(await words(), "朱红外衫");
  const before = await data();
  assert(!before.best.T00);
  await snap("art");
  await tap("点击调色");
  const first = "先蘸朱砂，在碟里轻点两下";
  const white = "换蛤粉，在碟里轻点四下";
  await seen(first);
  await seen("目标色");
  await seen("先选一种颜料");
  assert.deepEqual(await data(), before);
  await snap("pick");
  await tap("石青");
  await dip();
  assert((await words())["先选一种颜料"]);
  await tap("朱砂");
  await seen("在碟里轻点两下");
  await seen("轻点少添，长划多添");
  const selected = await words();
  assert(selected["轻点少添，长划多添"].y < selected["在碟里轻点两下"].y);
  assert(!selected["1"]);
  await snap("selected");
  const { x, y, k } = await layout();
  const drag = async () => {
    await p.mouse.move(x - 64 * k, y);
    await p.mouse.down();
    await p.mouse.move(x + 64 * k, y, { steps: 4 });
    await p.mouse.up();
  };
  const mark = swipe ? drag : dip;
  await mark();
  await seen(swipe ? white : "再轻点一下");
  assert(!(await words())["轻点少添，长划多添"]);
  await tap("给妈妈瞧瞧");
  assert.deepEqual(await data(), before);
  await tap("重调");
  await seen("先选一种颜料");
  assert(!(await words())["1"]);
  for (const [color, n, pick, action] of [
    ["朱砂", swipe ? 1 : 2, first, "在碟里轻点两下"],
    ["蛤粉", swipe ? 2 : 4, white, "在碟里轻点四下"],
    ["朱砂", swipe ? 4 : 7, "再蘸朱砂，在碟里轻点七下", "在碟里轻点七下"],
  ]) {
    await seen(pick);
    await tap(color);
    await seen(action);
    for (let i = 0; i < n; i++) await mark();
    await snap(color + n);
  }
  await tap("给妈妈瞧瞧");
  await seen("完全契合");
  await seen("99.2%");
  await seen("明 · 仇英 · 台北故宫博物院藏 · 局部");
  if (swipe) await p.waitForTimeout(1200);
  await snap("scored");
  assert.equal((await data()).saved.length, 0);
  await tap("收入丹青谱");
  await seen("已收入丹青谱");
  assert.deepEqual(await data(), before);
  await tap("开始第一题");
  await seen("点击调色");
  const garment = (id) => season.find((art) => art.id === id).parts[0].name;
  checkPainting(await words(), garment(before.id));
  assert.equal((await data()).id, before.id);
  await snap("second");
  const [, , , , l, t] = await p.evaluate(() => window.painting);
  await press(l + 1, t + 1);
  await seen("先选一种颜料");
  await seen("给妈妈瞧瞧");
  assert(!(await words())["1"]);
  assert.deepEqual(await data(), before);
  assert(!(await words())["跳过教学"]);

  assert.equal(
    JSON.parse(await read(progressKey + ".guide")).saved[0].id,
    "T00",
  );
  await tap("石青");
  await seen("点这里，或来回涂");
  await dip();
  await tap("丹青谱");
  await seen("汉宫春晓 · 99.2%");
  await snap("book");
  await tap("调色教学  ›");
  await seen("点击调色");
  await tap("跳过教学");
  await seen("给妈妈瞧瞧");
  assert((await words())["1"]);
  await tap("下一题");
  assert((await words())["给妈妈瞧瞧"]);
  await p.reload();
  await seen("点击调色");
  // Reload draws a new opener from the uncollected paintings.
  checkPainting(await words(), garment((await data()).id));
  assert((await words())["1 / " + season.length]);
  await tap("丹青谱");
  await seen("汉宫春晓 · 99.2%");
  await p.close();
  console.log(width, height, "新手引导、收藏、下一题、点画调色和重启通过");
}
try {
  await play(390, 844, false);
  await play(320, 568, true);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
