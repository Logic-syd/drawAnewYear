// Check the complete album in the actual web build, including the slow
// path that has to fetch an older painting before it can make a keepsake.
import { chromium } from "playwright-core";
import {
  readFileSync as file,
  mkdirSync,
  writeFileSync as write,
} from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { season, rootDir, cases } from "./season-deck.mjs";
import { SeasonRound } from "../src/seasonRound.ts";
import { drive, key } from "./festival-driver.mjs";
import { publicGame, shareQuery } from "../src/festival/day.ts";
const site = resolve(process.env.SEASON_SITE || rootDir + "/site");
const out = resolve(process.env.POSTERS_OUT || rootDir + "/posters");
mkdirSync(out, { recursive: true });
const answers = cases;
const expected = Object.fromEntries(
  answers.map((r) => [r.id, publicGame + "?" + shareQuery(r.id, r.score)]),
);
let seed = "";
const g = new SeasonRound(
  {
    read: () => "",
    write: (v) => {
      seed = v;
    },
  },
  season,
);
while (!g.finished) {
  const { taps } = answers.find((r) => r.id === g.art.id);
  for (const i of taps) g.add(i);
  g.confirm();
  g.collect();
  g.advance();
}
assert.equal(g.saved.length, season.length);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const errors = [];
const origin = "http://localhost:7123/drawAnewYear/";
try {
  const p = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 375, height: 720 },
    reducedMotion: "reduce",
  });
  p.on("pageerror", (e) => errors.push(e.message));
  let fail = true;
  await p.route("**/*", (route) => {
    const url = route.request().url(),
      name = url.slice(origin.length);
    if (url === origin)
      return route.fulfill({
        contentType: "text/html",
        body: file(join(site, "index.html")),
      });
    if (
      !url.startsWith(origin) ||
      !/^silk\/[A-Z]\d\d-[\da-f]{12}\.jpg$/.test(name)
    ) {
      errors.push(url);
      return route.abort();
    }
    if (fail && name.startsWith("silk/" + g.saved[1].id + "-")) {
      fail = false;
      return route.abort();
    }
    return route.fulfill({
      contentType: "image/jpeg",
      body: file(join(site, name)),
    });
  });
  await p.addInitScript(
    ({ key, seed }) => {
      localStorage.setItem(key, seed);
      const proto = CanvasRenderingContext2D.prototype,
        reset = proto.setTransform,
        paint = proto.fillText,
        image = proto.drawImage;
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
      proto.drawImage = function (src, ...a) {
        if (
          src instanceof HTMLImageElement &&
          !this.canvas.isConnected &&
          this.canvas.width === 1080
        )
          window.exported = src.src;
        return image.call(this, src, ...a);
      };
    },
    { key, seed },
  );
  await p.goto(origin);
  const v = drive(
    p,
    out,
    (x, y) => p.touchscreen.tap(x, y),
    (k) => p.evaluate((k) => localStorage.getItem(k), k),
  );
  await v.tap("丹青谱");
  for (const [i, saved] of g.saved.entries()) {
    if (i > 0 && i % 5 === 0) await v.tap("下一页");
    const work = season.find((a) => a.id === saved.id);
    await v.tap(work.title + " · " + work.parts[0].name);
    if (i === 1) {
      await v.seen("重试加载原画");
      assert(!(await v.words())["保存年签"]);
      await v.tap("重试加载原画");
    }
    await v.seen("保存年签");
    await v.bounds();
    await v.tap("保存年签");
    const img = p.locator("section[role=dialog] img");
    await img.waitFor();
    const actual = await p.evaluate(() => window.exported);
    assert(actual.startsWith(origin + "silk/" + work.id + "-"));
    const bytes = Buffer.from(
      (await img.getAttribute("src")).split(",")[1],
      "base64",
    );
    assert.equal(bytes.readUInt32BE(16), 1080);
    assert.equal(bytes.readUInt32BE(20), 1590);
    write(join(out, work.id + ".png"), bytes);
    await p.getByRole("button", { name: "返回", exact: true }).tap();
    await v.tap("返回");
  }
  assert(!fail);
  assert.deepEqual(errors, []);
  assert.equal((await v.data()).saved.length, season.length);
  write(join(out, "links.json"), JSON.stringify(expected, null, 2));
  console.log(
    season.length +
      " 件收藏逐张导出，原画、成绩单页、缺图重试、1080×1590 和存档完整性通过",
  );
} finally {
  await browser.close();
}
