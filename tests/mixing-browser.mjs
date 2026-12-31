// Exercise the downloadable file itself. No web server or remote images.
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { chromium } from "playwright-core";
import { edition, friends } from "../cloak/friends50.mjs";
import { lesson } from "../src/guide.ts";
import { teaching } from "../mixing/decks.mjs";
import { pigments } from "../src/core.ts";
import { captureLabels, checkPainting, drive } from "./festival-driver.mjs";

const root = new URL("../web/mixing/", import.meta.url);
const page = "https://mixing.test/";
const html = read(new URL("play/index.html", root));
assert.doesNotMatch(
  html.toString(),
  /DANQING_API_KEY|api\.openai|api\/notes|taps":\[|witnesses":|合成配方/,
);
const audit = JSON.parse(read(new URL("0.2.json", root)));
const answers = new Map(audit.witnesses.friends.map((t) => [t.id, t.solution]));
const old = "nian.cloak.studio.v1." + edition,
  key = old + ".mix02";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const errors = [];
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", (route) => {
    if (route.request().url() === page)
      return route.fulfill({ contentType: "text/html", body: html });
    errors.push(route.request().url());
    return route.abort();
  });
  await captureLabels(p);
  await p.addInitScript((old) => {
    if (
      localStorage.getItem(old) === null &&
      localStorage.getItem(old + ".mix02") === null
    ) {
      localStorage.setItem(old, "原版存档");
      localStorage.setItem(old + ".guide", "1");
    }
  }, old);
  const get = (k) => p.evaluate((k) => localStorage.getItem(k), k);
  const state = async () => JSON.parse(await get(key));
  const { tap, seen, words, layout, paint, bounds } = drive(
    p,
    "web/mixing",
    (x, y) => p.touchscreen.tap(x, y),
    get,
  );
  await p.goto(page);
  await seen("跳过教学");
  await tap("点击调色");
  await tap("朱砂");
  await seen("每笔一份，长短都一样");
  assert(!(await words())["1"]);
  const { x, y, k } = await layout();
  await p.mouse.move(x - 70 * k, y);
  await p.mouse.down();
  for (const sign of [1, -1, 1])
    await p.mouse.move(x + sign * 70 * k, y, { steps: 3 });
  await p.mouse.up();
  await seen("再轻点三下");
  await tap("重调");
  // Check both sides of the actual brush after selecting and applying paint.
  const { x: cx, y: cy, k: scale } = await layout();
  async function pixels(points, expected) {
    const actual = await p.evaluate(
      ({ cx, cy, scale, points }) => {
        const c = document.querySelector("canvas").getContext("2d");
        return points.map(([u, v]) => {
          const rgba = c.getImageData(
            (cx + (u - 241) * scale) * devicePixelRatio,
            (cy + (v - 101) * scale) * devicePixelRatio,
            1,
            1,
          ).data;
          return (
            "#" +
            Array.from(rgba.slice(0, 3), (v) => v.toString(16).padStart(2, "0"))
              .join("")
              .toUpperCase()
          );
        });
      },
      { cx, cy, scale, points },
    );
    assert.deepEqual(actual, expected);
  }
  const sample = [
    [29, 85],
    [79, 85],
  ];
  async function checkTarget(target) {
    await seen("目标色");
    const labels = Object.keys(await words());
    assert(!labels.some((t) => /^(原色$|我的$|试添)/.test(t)));
    await pixels(sample, [target, target]);
  }
  const result = [
    [167, 289],
    [183, 289],
  ];
  const reds = [lesson.parts[0].color, audit.tutorial.color];
  await paint(teaching);
  await checkTarget(reds[0]);
  await tap("给妈妈瞧瞧");
  await seen(audit.tutorial.score.toFixed(1) + "%");
  await pixels(result, reds);
  await tap("收入丹青谱");
  await seen("已收入丹青谱");
  assert.equal(
    JSON.parse(await get(key + ".guide")).saved[0].color,
    audit.tutorial.color,
  );
  assert.equal((await state()).saved.length, 0);
  await tap("开始第一题");

  for (let i = 0; i < friends.length; i++) {
    await seen("点击调色");
    const { id } = await state();
    const card = friends.find((c) => c.id === id);
    checkPainting(await words(), card.parts[0].name);
    await tap("点击调色");
    await seen("先选一种颜料");
    if (i === 0) {
      await tap("下一题");
      await seen("先选一种颜料");
      assert.equal((await state()).id, id);
      await tap("藤黄");
      await tap("石绿");
      assert(!(await words())["1"]);
    }
    const { steps, score, hex } = answers.get(id);
    await paint(steps.slice(0, -1));
    if (i === 0) {
      await tap("给妈妈瞧瞧");
      await seen("接着调");
      assert((await state()).best[id].rating < 99);
      await tap("接着调");
    }
    const target = card.parts[0].color;
    await tap(pigments[steps.at(-1)]);
    await checkTarget(target);
    await p.touchscreen.tap(cx, cy);
    await checkTarget(target);
    await tap("给妈妈瞧瞧");
    await seen(score.toFixed(1) + "%");
    await pixels(result, [target, hex]);
    await tap("收入丹青谱");
    await seen("已收入丹青谱");
    const { saved, best } = await state();
    assert.equal(saved.length, i + 1);
    assert.equal(saved[0].color, hex);
    assert.equal(saved[0].rating, score);
    assert.deepEqual(
      best[id].contacts,
      pigments.map((_, j) => steps.filter((t) => t === j).length),
    );
    if (i === 0) await bounds();
    await tap(i === friends.length - 1 ? "看成绩单" : "下一题");
  }
  const end = "新衣都收入丹青谱啦，点开看看你的得意之作";
  await seen(end);
  await p.reload();
  await seen(end);
  assert.equal((await state()).saved.length, friends.length);
  assert.equal(await get(old), "原版存档");
  assert.equal(await get(old + ".guide"), "1");
  assert.deepEqual(errors, []);
  console.log(
    "调色 0.2 · 离线教学、触屏、接着调、50 题收藏、重启和存档隔离通过",
  );
} finally {
  await browser.close();
}
