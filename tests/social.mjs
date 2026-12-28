import { chromium } from "playwright-core";
import {
  mkdirSync,
  readFileSync as file,
  writeFileSync as write,
} from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import {
  drive,
  fixedDay,
  key,
  near,
  logKey,
  openPalette,
} from "./festival-driver.mjs";
import { season, rootDir, cases } from "./season-deck.mjs";
import { publicGame } from "../src/festival/day.ts";

const site = resolve(process.env.SEASON_SITE || rootDir + "/site");
const out = resolve(process.env.SOCIAL_OUT || rootDir + "/social");
mkdirSync(out, { recursive: true });
const root = "https://color.test/drawAnewYear/";
const chrome = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const errors = [];
async function open({
  width = 390,
  height = 844,
  mode = "copy",
  query = "",
  first = "L01",
  offline = false,
  returning = !offline,
  context,
} = {}) {
  const options = {
    isMobile: true,
    hasTouch: true,
    viewport: { width, height },
    reducedMotion: "reduce",
    deviceScaleFactor: 1.5,
  };
  const p = context ? await context.newPage() : await chrome.newPage(options);
  p.setDefaultTimeout(8700);
  p.on("pageerror", (err) => {
    errors.push(err.stack);
    console.error(err.message);
  });
  await p.route("**/*", (route) => {
    const url = route.request().url();
    if (offline) {
      errors.push("Offline build requested " + url.slice(0, 100));
      return route.abort();
    }
    if (!url.startsWith(root)) {
      errors.push(url.slice(0, 100));
      return route.abort();
    }
    const name = url.slice(root.length).split(/[?#]/)[0] || "index.html";
    if (
      !/^(?:index.html|notes.html|silk\/[A-Z]\d\d-[\da-f]{12}\.jpg)$/.test(name)
    ) {
      errors.push("unexpected URL " + url);
      return route.abort();
    }
    return route.fulfill({
      contentType: name.endsWith(".jpg") ? "image/jpeg" : "text/html",
      body: file(join(site, name)),
    });
  });
  await p.addInitScript(
    ({ initial, mode, now, size, key, returning }) => {
      if (returning) localStorage.setItem(key + ".guide", "1");
      const random = Math.random;
      let j = size - 1;
      Math.random = () => (j > 0 ? (j-- === initial ? 0 : 0.9999) : random());
      window.now = now;
      Date.now = () => window.now;
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (t) => {
            if (mode === "blocked") throw Error("denied");
            window.copied = t;
          },
        },
      });
      Object.defineProperty(navigator, "share", {
        value:
          mode === "native" || mode === "cancel"
            ? async (v) => {
                if (mode === "cancel")
                  throw new DOMException("cancelled", "AbortError");
                window.shared = v;
              }
            : undefined,
      });
      const proto = CanvasRenderingContext2D.prototype,
        reset = proto.setTransform,
        paint = proto.fillText;
      window.lines = {};
      proto.setTransform = function (...args) {
        if (this.canvas.isConnected) window.lines = {};
        return reset.apply(this, args);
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
    },
    {
      key,
      returning,
      size: season.length,
      initial: season.findIndex((x) => x.id === first),
      mode,
      now: fixedDay,
    },
  );
  if (offline) {
    // Load the HTML bytes into a fresh non-HTTP origin, with no network.
    await p.goto("about:blank");
    // The single file includes all JPEGs. Give the automation bridge
    // time to transfer the document, especially on shared CI runners.
    await p.setContent(file(rootDir + "/index.html", "utf8"), {
      timeout: 70000,
    });
  } else await p.goto(root + query);
  const api = drive(
    p,
    out,
    (x, y) => p.touchscreen.tap(x, y),
    (key) => p.evaluate((k) => localStorage.getItem(k), key),
  );
  await openPalette(api, offline);
  return api;
}
async function exportCard(v, name) {
  await v.tap("保存年签");
  const preview = v.p.locator("section[role=dialog] img");
  await preview.waitFor();
  const bytes = Buffer.from(
    (await preview.getAttribute("src")).split(",")[1],
    "base64",
  );
  assert.equal(bytes.readUInt32BE(16), 1080);
  assert.equal(bytes.readUInt32BE(20), 1590);
  const save = v.p.getByRole("link", { name: "下载年签" });
  assert((await save.getAttribute("download")).includes("月蓝外衫"));
  const download = v.p.waitForEvent("download");
  await save.tap();
  const path = await (await download).path();
  assert(bytes.equals(file(path)));
  write(join(out, name + ".png"), bytes);
  await v.p.getByRole("button", { name: "返回", exact: true }).tap();
  await v.seen("给朋友的年签");
}
async function friend() {
  const v = await open({
    query: "?v=abc&challenge=M06&mark=989&other=private#nothing",
    returning: false,
  });
  const { p, tap, paint, seen, shot, data, report } = v;
  assert(!p.url().includes("challenge"));
  assert(!p.url().includes("mark"));
  await seen("月蓝外衫");
  await seen("好友 98.9%");
  assert.deepEqual((await data()).best, {});
  await v.bounds();
  await shot("friend");
  await paint(near);
  await tap("给妈妈瞧瞧");
  await seen("打成平手！这回请妈当裁判");
  await tap("接着调");
  await tap("墨");
  await v.dip();
  await tap("给妈妈瞧瞧");
  await seen("99.4%");
  await seen("比好友高 0.5 分，妈可看见了！");
  await v.bounds();
  await shot("friend-result");
  await tap("晒给朋友");
  await v.bounds();
  await shot("share");
  await tap("复制同题链接");
  await seen("同题链接已复制，去发给朋友吧");
  const copied = await p.evaluate(() => window.copied);
  assert.equal(copied, root + "?challenge=M06&mark=994");
  await exportCard(v, "link");
  await tap("返回");
  assert.equal((await data()).saved.length, 0);
  await tap("收入丹青谱");
  await tap("丹青谱");
  await tap("持表对菊 · 月蓝外衫");
  await seen("给朋友的年签");
  await seen("99.4%");
  await tap("返回");
  await tap("返回");
  await tap("回原题");
  await seen("2 / " + season.length);
  const q = await report();
  assert.deepEqual(q.activity, {
    friend: 1,
    answer: 1,
    card: 2,
    invite: 1,
    save: 1,
    stamp: 0,
    today: 0,
  });
  assert.equal(q.cards.M06.recovered, 1);
  const code = await p.evaluate(
    (k) => JSON.parse(localStorage.getItem(k)).report,
    logKey,
  );
  await p.goto(copied);
  await seen("这件已入丹青谱，99.4%！");
  await tap("晒我的年签");
  await seen("99.4%");
  await tap("返回");
  assert.equal((await data()).saved.length, 1);
  assert.equal((await report()).activity.friend, 1);
  await p.goto(root + "notes.html#" + code);
  await p.locator("#import").tap();
  await p.waitForFunction(() =>
    document.querySelector("#socialNote")?.textContent.includes("1 次交了卷"),
  );
  assert(!p.url().includes("DQ2."));
  assert(
    (await p.locator("#dailyNote").innerText()).includes("点保存年签 1 次"),
  );
  await p.close();
  console.log(
    "网页好友同题 · 平手、追分、收藏、回原题、重复邀请和 DQ2 回执验证通过",
  );
}
async function daily() {
  const v = await open({ first: "M06" });
  const { p, tap, seen, cal, data, report, paint, shot } = v;
  const today = (await cal()).pick.id;
  assert.notEqual(today, "M06");
  await seen("月蓝外衫");
  await paint(near);
  await tap("给妈妈瞧瞧");
  await tap("接着调");
  await tap("墨");
  await tap("今日一色");
  await seen("来调今日色");
  await shot("day");
  await v.bounds();
  await tap("来调今日色");
  await openPalette(v);
  const piece = season.find((a) => a.id === today);
  await seen(piece.parts[0].name);
  await seen("12月30日");
  await tap("朱砂");
  await v.dip();
  await tap("给妈妈瞧瞧");
  await seen("今日已盖印 · 连续 1 天");
  await shot("daily-result");
  const marker = (await cal()).stamps[0];
  assert.equal(marker.color, (await data()).best[today].color);
  assert.equal((await report()).activity.stamp, 1);
  await tap("回原题");
  await seen("每笔一份，长短都一样");
  await seen("11");
  await v.dip();
  await seen("6");
  await tap("给妈妈瞧瞧");
  await seen("99.4%");
  assert.equal((await report()).cards.M06.recovered, 1);
  await tap("今日已印");
  await seen("再调一回");
  await tap("再调一回");
  await openPalette(v);
  await seen(piece.parts[0].name);
  await tap("藤黄");
  await v.dip();
  await tap("给妈妈瞧瞧");
  await tap("回原题");
  await seen("99.4%");
  assert.equal((await cal()).stamps.length, 1);
  assert.equal((await report()).activity.stamp, 1);
  assert.equal((await data()).saved.length, 0);
  await p.evaluate(() => {
    window.now += 86400000;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await tap("今日一色");
  await seen("来调今日色");
  assert.notEqual((await cal()).pick.id, today);
  await tap("来调今日色");
  await openPalette(v);
  await seen("12月31日");
  await tap("石绿");
  await v.dip();
  await tap("给妈妈瞧瞧");
  await seen("今日已盖印 · 连续 2 天");
  await tap("回原题");
  await tap("今日已印");
  await v.bounds();
  await seen("近七日　·　连续 2 天　·　共 2 天");
  assert.equal((await report()).activity.stamp, 2);
  assert((await report()).returned);
  await shot("two-days");
  await tap("12/30");
  await seen("12月30日的年签");
  await seen("复制同题链接");
  await tap("复制同题链接");
  await seen("同题链接已复制，去发给朋友吧");
  const stored = (await cal()).stamps[0];
  assert.equal(
    await p.evaluate(() => window.copied),
    root + "?challenge=" + today + "&mark=" + stored.score,
  );
  await tap("返回");
  await seen("近七日　·　连续 2 天　·　共 2 天");
  assert.equal((await data()).saved.length, 0);
  const code = await p.evaluate(
    (k) => JSON.parse(localStorage.getItem(k)).report,
    logKey,
  );
  await p.goto(root + "notes.html#" + code);
  await p.locator("#import").tap();
  await p.waitForFunction(() =>
    document
      .querySelector("#dailyNote")
      ?.textContent.includes("共盖了 2 枚日印"),
  );
  assert(
    (await p.locator("#dailyNote").innerText()).includes(
      "1 份在不同日期盖过印",
    ),
  );
  await p.close();
  console.log("每日一色 · 当日重试、跨日连签、打断后补一笔墨和看板通过");
}
async function shareModes() {
  for (const [mode, width, height] of [
    ["native", 320, 568],
    ["blocked", 360, 640],
    ["cancel", 430, 930],
    ["copy", 1100, 700],
  ]) {
    const v = await open({
      mode,
      width,
      height,
      first: "M06",
      query: "?challenge=M88&mark=999",
    });
    const { p, tap, seen } = v;
    await seen("1 / " + season.length);
    await tap("今日一色");
    await v.bounds();
    await tap("返回");
    await tap("朱砂");
    await v.dip();
    await tap("给妈妈瞧瞧");
    await tap("晒给朋友");
    await seen("给朋友的年签");
    await v.bounds();
    await v.shot("invite-" + width);
    if (mode === "native") {
      await tap("发给朋友");
      await p.waitForFunction(() => window.shared);
      const data = await p.evaluate(() => window.shared);
      assert(data.url.startsWith(root + "?challenge=M06&mark="));
      assert(data.text.includes("退货"));
      await tap("复制链接");
      await seen("同题链接已复制，去发给朋友吧");
      assert.equal(await p.evaluate(() => window.copied), data.url);
    } else if (mode === "cancel") {
      await tap("发给朋友");
      await seen("年签还在这儿，想发再发");
      assert.equal(await p.evaluate(() => window.copied), undefined);
    } else if (mode === "blocked") {
      await tap("复制同题链接");
      const field = p.getByRole("textbox", { name: "好友同题链接" });
      await field.waitFor();
      assert(
        (await field.inputValue()).startsWith(root + "?challenge=M06&mark="),
      );
      await p.keyboard.press("Escape");
      assert.equal(await field.count(), 0);
    } else {
      await tap("复制同题链接");
      await seen("同题链接已复制，去发给朋友吧");
    }
    await tap("返回");
    await seen("接着调");
    await p.close();
  }
  console.log(
    "网页分享 · 小屏、宽屏、系统分享、取消、剪贴板被拒时手动复制通过",
  );
}
async function offline() {
  const v = await open({ offline: true, first: "M06" });
  await v.seen("月蓝外衫");
  await v.paint(near);
  await v.tap("给妈妈瞧瞧");
  await v.seen("98.9%");
  await v.tap("接着调");
  await v.tap("墨");
  await v.dip();
  await v.tap("给妈妈瞧瞧");
  await v.seen("99.4%");
  await v.tap("晒给朋友");
  await exportCard(v, "poster");
  await v.tap("复制同题链接");
  await v.seen("同题链接已复制，去发给朋友吧");
  assert.equal(
    await v.p.evaluate(() => window.copied),
    publicGame + "?challenge=M06&mark=994",
  );
  await v.p.close();
  console.log("离线网页 · 年签导出 1080×1590，二维码链接指向公开试玩页");
}
async function otherPage() {
  const context = await chrome.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 720 },
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
  });
  const a = await open({ context, first: "M06" });
  await a.tap("藤黄");
  await a.dip();
  await a.dip();
  const b = await open({ context, query: "?challenge=L12&mark=975" });
  await b.seen("金黄外袍");
  const answer = cases.find((item) => item.id === "L12");
  await b.paint(answer.taps);
  await b.tap("给妈妈瞧瞧");
  await b.tap("收入丹青谱");
  await b.seen("已收入丹青谱");
  assert.equal((await a.data()).saved.length, 1);
  await a.p.bringToFront();
  await a.seen("2");
  await a.dip();
  await a.seen("3");
  await a.tap("给妈妈瞧瞧");
  const data = await a.data();
  assert.equal(data.saved[0]?.id, "L12", "旧页不应冲掉好友页刚收藏的衣物");
  assert.equal(data.best.M06.contacts[1], 3);
  await a.tap("丹青谱");
  await a.seen("雍正皇后像 · 金黄外袍");
  await b.p.bringToFront();
  await b.tap("回原题");
  const merged = await b.data();
  assert(merged.best.M06 && merged.best.L12 && merged.saved.length === 1);
  await context.close();
  console.log("多窗口 · 从另一页接好友题，原页三笔藤黄、两边成绩和收藏都保留");
}
try {
  if (!process.argv.includes("--poster-only")) {
    await otherPage();
    if (!process.argv.includes("--tabs-only")) {
      await friend();
      await daily();
      await shareModes();
    }
  }
  if (!process.env.SEASON_SITE && !process.argv.includes("--tabs-only"))
    await offline();
  assert.deepEqual(errors, []);
} finally {
  await chrome.close();
}
