// Play through the first order using only the on-screen labels and gestures.
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { lesson } from "../src/guide.ts";
import { captureLabels, checkPainting, drive } from "./festival-driver.mjs";
import { rootDir, progressKey, season } from "./season-deck.mjs";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const out = rootDir + "/guide";
mkdirSync(out, { recursive: true });
const errors = [];
async function checkLessonArt(p) {
  const { pixels, frame, swatches } = await p.evaluate((part) => {
    const [sx, sy, sw, sh, x, y, w, h] = window.painting;
    const ctx = document.querySelector("canvas").getContext("2d");
    const swatches = [[part.x, part.y], part.sample].map(([u, v]) => {
      const px = x + ((u + 0.5 - sx) * w) / sw;
      const py = y + ((v + 0.5 - sy) * h) / sh;
      return [
        ...ctx.getImageData(px * devicePixelRatio, py * devicePixelRatio, 1, 1)
          .data,
      ];
    });
    return { pixels: window.paintingSize, frame: window.painting, swatches };
  }, lesson.parts[0]);
  assert.deepEqual(pixels, [lesson.w, lesson.h]);
  const [, , sw, sh, , , w, h] = frame;
  assert(sw >= 2 * w && sh >= 2 * h, "教学首屏取景至少要有两倍像素");
  for (const [r, g, b] of swatches)
    assert(r > g * 1.5 && r > b * 1.5, "提示圈和取色点都应在红衫上");
}
async function play(width, height, swipe) {
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: width === 390 ? 3 : 2,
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
  await captureLabels(p);
  // Count image allocations rather than requests. A cached URL can hide
  // duplicate preloads when opening the guide over the first question.
  await p.addInitScript(() => {
    window.imageCount = 0;
    window.Image = new Proxy(Image, {
      construct(target, args) {
        window.imageCount++;
        return Reflect.construct(target, args);
      },
    });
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
  await checkLessonArt(p);
  assert.equal(
    await p.evaluate(() => window.imageCount),
    3,
    "首题、下一题和教学各一张",
  );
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
  await seen("每笔一份，长短都一样");
  const selected = await words();
  assert(selected["每笔一份，长短都一样"].y < selected["在碟里轻点两下"].y);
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
  await seen("再轻点一下");
  assert(!(await words())["每笔一份，长短都一样"]);
  await tap("给妈妈瞧瞧");
  assert.deepEqual(await data(), before);
  await tap("重调");
  await seen("先选一种颜料");
  assert(!(await words())["1"]);
  for (const [color, n, pick, action] of [
    ["朱砂", 2, first, "在碟里轻点两下"],
    ["蛤粉", 4, white, "在碟里轻点四下"],
    ["朱砂", 7, "再蘸朱砂，在碟里轻点七下", "在碟里轻点七下"],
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
  for (const line of lesson.note.split("\n")) await seen(line);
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
