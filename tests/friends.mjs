// Real browser/server flow. Start on a known card after the tutorial,
// observe canvas text and capture copies without touching the OS clipboard.
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync as file, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { season } from "../cloak/season.mjs";
import { playtestServer } from "../cloak/trial/server.mjs";
import { pigments } from "../src/core.ts";
import { decodeReport } from "../src/trial/records.ts";
import { near, openPalette, recoveredCounts } from "./festival-driver.mjs";

const src = resolve(process.env.SEASON_SITE || "web/season/site");
const out = resolve(process.env.FRIENDS_OUT || "web/season/friends");
mkdirSync(out, { recursive: true });
const ids = new Set(season.map((a) => a.id)),
  key = "nian.cloak.studio.v1",
  logKey = "nian.cloak.playtest.1";
const admin = randomBytes(26).toString("hex");
const initial = season.findIndex((x) => x.id === "M06");
const errors = [],
  requests = [];
const ready = async (server) => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port + "/";
};
const staticServer = createServer((req, res) => {
  requests.push(req.url);
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  if (path === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }
  const match =
    /^\/drawAnewYear\/(notes\.html|silk\/[A-Z]\d\d-[\da-f]{12}\.jpg)?$/.exec(
      path,
    );
  if (!match) {
    res.writeHead(404);
    res.end();
    return;
  }
  const name = match[1] || "index.html";
  res.writeHead(200, {
    "Content-Type": name.endsWith(".html")
      ? "text/html; charset=utf-8"
      : "image/jpeg",
  });
  res.end(file(join(src, name)));
});
const service = playtestServer({ dbFile: ":memory:", site: src, admin });
const root = (await ready(staticServer)) + "drawAnewYear/";
const auto = await ready(service);
const readRemote = async () =>
  await (
    await fetch(auto + "api/notes", {
      headers: { Authorization: "Bearer " + admin },
    })
  ).json();
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const capture = (page, name) =>
  page.screenshot({ path: join(out, name + ".jpg"), quality: 90 });
const watch = (page) => {
  page.setDefaultTimeout(11500);
  page.on("pageerror", (err) => {
    errors.push(err.message);
    console.error(err.message);
  });
  page.on("request", (r) => {
    if (
      !r.url().startsWith("http://127.0.0.1:") &&
      !r.url().startsWith("blob:")
    )
      errors.push(r.url().slice(0, 40));
  });
};
async function game(base, width, height, blocked = false) {
  const context = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    viewport: { width, height },
    deviceScaleFactor: 1.5,
    reducedMotion: "reduce",
  });
  const p = await context.newPage();
  watch(p);
  await p.addInitScript(
    ({ initial, blocked, key }) => {
      const random = Math.random;
      let j = 34;
      Math.random = () => (j > 0 ? (j-- === initial ? 0 : 0.9999) : random());
      if (blocked)
        Object.defineProperty(window, "localStorage", {
          get() {
            throw Error("unavailable");
          },
        });
      else localStorage.setItem(key + ".guide", "1");
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (t) => {
            window.copied = t;
          },
        },
      });
      window.lines = {};
      const c = CanvasRenderingContext2D.prototype,
        draw = c.fillText,
        reset = c.setTransform;
      c.setTransform = function (...a) {
        if (this.canvas.isConnected) window.lines = {};
        return reset.apply(this, a);
      };
      c.fillText = function (t, x, y, ...a) {
        if (this.canvas.isConnected) {
          const pt = this.getTransform().transformPoint({ x, y });
          window.lines[t] = [pt.x / devicePixelRatio, pt.y / devicePixelRatio];
        }
        return draw.call(this, t, x, y, ...a);
      };
    },
    { initial, blocked, key },
  );
  await p.goto(base + "?v=check", { timeout: 30000 });
  const seen = async (word) => {
    try {
      await p.waitForFunction((t) => !!window.lines[t], word);
    } catch (error) {
      console.error(
        "missing",
        word,
        await p.evaluate(() => Object.keys(window.lines)),
      );
      throw error;
    }
  };
  const at = (t) => p.evaluate((t) => window.lines[t], t);
  const tap = async (t) => {
    await seen(t);
    await p.touchscreen.tap(...(await at(t)));
  };
  await openPalette({ p, seen, tap }, blocked);
  await seen("月蓝外衫");
  const left = await at("朱砂"),
    right = await at("石青"),
    s = (right[0] - left[0]) / 262.5;
  const x = left[0] + 197.25 * s,
    y = left[1] - 161 * s;
  const dip = () => p.touchscreen.tap(x, y);
  const pixel = (dx = 0) =>
    p.evaluate(
      ({ x, y }) =>
        Array.from(
          document
            .querySelector("canvas")
            .getContext("2d")
            .getImageData(x * devicePixelRatio, y * devicePixelRatio, 1, 1)
            .data,
        ),
      { x: x + s * dx, y },
    );
  // The wet tip fades over eight actual canvas redraws. A fixed delay
  // flakes on loaded CI workers long before the last redraw is complete.
  const settled = async (target, dx = 0) => {
    try {
      await p.waitForFunction(
        ({ x, y, target }) => {
          const px = document
            .querySelector("canvas")
            .getContext("2d")
            .getImageData(
              x * devicePixelRatio,
              y * devicePixelRatio,
              1,
              1,
            ).data;
          return target.every((n, i) => px[i] === n);
        },
        { x: x + s * dx, y, target },
        { polling: 70, timeout: 6000 },
      );
    } finally {
      assert.deepEqual(await pixel(dx), target);
    }
  };
  const data = () =>
    p.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  const report = async () =>
    decodeReport(
      await p.evaluate(
        (k) => JSON.parse(localStorage.getItem(k)).report,
        logKey,
      ),
      ids,
    );
  const book = async () => {
    await tap("丹青谱");
    await tap("试玩小记");
    await p.locator("#diary").waitFor();
  };
  const close = async () => {
    await p.locator("#noteBack").tap();
    await tap("返回");
  };
  const copy = async () => {
    await p.locator("#noteCopy").tap();
    return p.evaluate(() => window.copied);
  };
  return {
    p,
    tap,
    seen,
    at,
    dip,
    pixel,
    settled,
    data,
    report,
    book,
    close,
    copy,
    x,
    y,
    s,
  };
}
const swatch = [150, 167, 193, 255];
async function staticChecks() {
  const {
    p,
    tap,
    seen,
    at,
    dip,
    pixel,
    settled,
    data,
    report,
    book,
    close,
    copy,
  } = await game(root, 390, 844);
  await tap("石绿");
  await tap("藤黄");
  await tap("朱砂");
  assert.equal((await report()).cards.M06.started, 0);
  for (const [j, i] of near.entries()) {
    if (j && i !== near[j - 1]) await tap(pigments[i]);
    await dip();
  }
  await settled(swatch);
  await tap("给妈妈瞧瞧");
  await seen("98.9%");
  await seen("我的颜色 · 偏亮");
  await capture(p, "01-close");
  await tap("接着调");
  await seen("每笔一份，长短都一样");
  assert.deepEqual(await pixel(), swatch);
  await seen("11");
  await seen("5");
  await seen("1");
  await tap("墨");
  assert.deepEqual(await pixel(), swatch);
  assert.equal((await report()).cards.M06.continued, 0);
  await capture(p, "02-resume");
  await dip();
  await seen("6");
  await settled([149, 164, 188, 255]);
  await tap("给妈妈瞧瞧");
  await seen("99.4%");
  await capture(p, "03-high");
  await tap("收入丹青谱");
  await seen("已收入丹青谱");
  assert.deepEqual((await data()).saved[0].counts, recoveredCounts);
  assert.equal(await at("接着调"), undefined);
  await book();
  assert(!(await p.locator("#noteAllow").isVisible()));
  await capture(p, "04-note");
  const first = await copy();
  assert([1, 2].some((v) => first.includes(root + "notes.html#DQ" + v + ".")));
  const q = decodeReport(first.split("#")[1], ids);
  assert.equal(q.cards.M06.submitted, 2);
  assert.equal(q.cards.M06.resubmitted, 1);
  assert.equal(q.cards.M06.recovered, 1);
  assert.equal(q.cards.M06.saved, 1);
  assert(!first.includes("98.9") && !first.includes("99.4"));
  assert(!first.includes(recoveredCounts.join(",")));
  await close();
  await tap("下一题");
  await seen("2 / 35");
  const id = (await data()).id;
  await openPalette({ p, seen, tap });
  await tap("下一题");
  assert.equal((await data()).id, id);
  await tap("藤黄");
  await dip();
  await tap("给妈妈瞧瞧");
  await tap("接着调");
  await seen("1");
  await tap("重调");
  await seen("先选一种颜料");
  await tap("下一题");
  await seen("3 / 35");
  await book();
  const second = await copy();
  const rr = decodeReport(second.split("#")[1], ids);
  assert.equal(rr.cards[id].skipped, 1);
  assert.equal(rr.cards[id].cleared, 1);
  assert.equal(rr.firstDepth, 2);
  assert.equal(rr.id, q.id);
  await p.reload();
  await seen("3 / 35");
  assert.deepEqual((await data()).saved[0].counts, recoveredCounts);
  assert.equal((await report()).firstDepth, 2);
  await p.close();
  assert(
    requests.every((path) => !path.includes("api/") && !/DQ[12]\./.test(path)),
  );
  console.log(
    "static",
    q.cards.M06.recovered,
    "98.9 → 99.4, book, reset, notes, reload",
  );
  return { first, second };
}
async function touchChecks() {
  const { p, x, y, s, tap, dip, seen, pixel, settled, report, data, book, at } =
    await game(root, 360, 640);
  const touch = await p.context().newCDPSession(p);
  const send = (type, dx) =>
    touch.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: dx === undefined ? [] : [{ x: x + s * dx, y }],
    });
  const swipe = async (cancel) => {
    await send("touchStart", -63);
    for (const dx of [-33, 0, 33, 63]) await send("touchMove", dx);
    await send(cancel ? "touchCancel" : "touchEnd");
  };
  for (const [j, i] of near.entries()) {
    if (i !== near[j - 1]) await tap(pigments[i]);
    await dip();
  }
  await tap("给妈妈瞧瞧");
  await seen("98.9%");
  await tap("接着调");
  await tap("蛤粉");
  // Sample outside the centre dabs, along the path of the swipe.
  const blank = await pixel(-45);
  await swipe(true);
  await seen("11");
  assert.deepEqual(await pixel(), swatch);
  assert.deepEqual(await pixel(-45), blank);
  await tap("给妈妈瞧瞧");
  await seen("98.9%");
  const same = (await report()).cards.M06;
  assert.equal(same.near, 1);
  assert.equal(same.submitted, 1);
  assert.equal(same.continued, 0);
  await tap("接着调");
  await swipe(false);
  await seen("12");
  const blended = [156, 173, 197, 255];
  assert.notDeepEqual(blank, blended);
  await settled(blended, -45);
  await tap("给妈妈瞧瞧");
  await seen("95.6%");
  assert.equal((await data()).best.M06.rating, 98.9);
  const after = (await report()).cards.M06;
  assert.equal(after.submitted, 2);
  assert.equal(after.continued, 1);
  assert.equal(after.resubmitted, 1);
  assert.equal(after.recovered, 0);
  await tap("接着调");
  await seen("12");
  await tap("藤黄");
  const remaining = 99 - (near.length + 1);
  for (let i = 0; i < remaining; i++) await dip();
  await seen(String(remaining));
  assert.equal(await at("颜料溢出了"), undefined);
  await swipe(true);
  await seen(String(remaining));
  await dip();
  await seen("颜料溢出了");
  await capture(p, "09-overflow");
  await tap("重来");
  await seen("先选一种颜料");
  assert.equal((await report()).cards.M06.spill, 1);
  await tap("下一题");
  await seen("2 / 35");
  await book();
  await p.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw Error("denied");
        },
      },
    });
    document.execCommand = () => false;
  });
  await p.locator("#noteCopy").tap();
  await p.locator("#noteText").waitFor();
  assert.equal(
    decodeReport((await p.locator("#noteText").inputValue()).split("#")[1], ids)
      .cards.M06.spill,
    1,
  );
  assert(
    await p
      .locator("#noteMessage")
      .innerText()
      .then((x) => x.includes("长按")),
  );
  await p.close();
  console.log(
    "touch drag 98.9 → 95.6, interrupted touches, unchanged resubmit, 100-contact spill, clipboard fallback passed",
  );
}
async function manage({ first, second }) {
  const p = await browser.newPage({ viewport: { width: 1180, height: 950 } });
  watch(p);
  await p.goto(first.split("\n")[1]);
  assert(!/DQ[12]\./.test(p.url()));
  await p.locator("#import").click();
  assert((await p.locator("#summary").innerText()).includes("1 份"));
  await p
    .locator("#codes")
    .fill(
      [first, second, second, "<img src=x onerror=alert()> DQ1.bad"].join("\n"),
    );
  await p.locator("#import").click();
  const note = await p.locator("#prompt").innerText();
  assert(
    note.includes("更新 1 份") &&
      note.includes("重复 2 份") &&
      note.includes("1 条无效"),
    note,
  );
  assert.equal(await p.locator("tbody tr").count(), 3);
  assert(
    !(await p.evaluate(() => JSON.stringify(localStorage).includes("onerror"))),
  );
  assert.equal(
    await p.locator("#summary strong").nth(1).textContent(),
    "100.0%",
  );
  assert.deepEqual(
    await p.locator("#firstDetails .bar span").allTextContents(),
    ["2 题", "1"],
  );
  await p.locator("#sort").selectOption("retryRate");
  assert.equal(
    await p.locator("tbody tr").first().locator("td").nth(4).textContent(),
    "100.0%",
  );
  await p.locator("#sort").selectOption("retries");
  const csv = p.waitForEvent("download");
  await p.locator("#csv").click();
  assert.match(file(await (await csv).path(), "utf8"), /月蓝外衫/);
  await p.reload();
  assert.equal(await p.locator("tbody tr").count(), 3);
  await capture(p, "05-import");
  await p.locator("#sample").click();
  assert.equal(
    await p.locator("#summary strong").first().textContent(),
    "16 份",
  );
  assert(await p.locator("#csv").isDisabled());
  await capture(p, "06-sample");
  await p.locator("#source").selectOption("old");
  assert.equal(
    await p.locator("#summary strong").first().textContent(),
    "3 份",
  );
  await p.locator("#sample").click();
  await p.locator("summary").first().click();
  const backup = p.waitForEvent("download");
  await p.locator("#backup").click();
  const txt = file(await (await backup).path());
  p.once("dialog", (d) => d.accept());
  await p.locator("#clear").click();
  assert.equal(await p.locator("tbody tr").count(), 0);
  await p
    .locator("#picker")
    .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: txt });
  await p.locator("tbody tr").first().waitFor();
  assert.equal(await p.locator("tbody tr").count(), 3);
  for (const width of [320, 375, 430, 810]) {
    await p.setViewportSize({ width, height: 760 });
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (width === 375) await capture(p, "07-phone-report");
  }
  await p.close();
  console.log(
    "dashboard verified hash receipt, duplicate & invalid messages, offline backup, CSV, phone widths",
  );
}

async function automatic() {
  const { p, book, close, tap, seen, dip, data, copy } = await game(
    auto,
    320,
    568,
  );
  await book();
  await p.locator("#noteAllow").waitFor();
  await capture(p, "08-server-consent");
  assert.deepEqual(await readRemote(), []);
  await p.context().setOffline(true);
  await p.locator("#noteAllow").tap();
  await p.getByText("暂时没连上", { exact: false }).waitFor();
  assert.deepEqual(await readRemote(), []);
  await p.context().setOffline(false);
  await p.getByText("已同步给作者。", { exact: true }).waitFor();
  const first = await readRemote();
  assert.equal(first.length, 1);
  await close();
  await tap("朱砂");
  await dip();
  await tap("给妈妈瞧瞧");
  await seen("接着调");
  await book();
  await p.getByText("已同步给作者。", { exact: true }).waitFor();
  const v = await readRemote();
  assert.equal(v.length, 1);
  assert.equal(decodeReport(v[0], ids).cards.M06.submitted, 1);
  const encoded = await copy();
  assert.equal(encoded.split("#")[1], v[0]);
  const review = await browser.newPage({
    viewport: { width: 1100, height: 910 },
  });
  watch(review);
  await review.goto(auto + "notes.html");
  assert(await review.locator("#admin").isVisible());
  await review.locator("#password").fill("invalid");
  await review.locator("#fetch").click();
  await review.getByText(/读取未成功/).waitFor();
  assert.equal(await review.locator("#password").inputValue(), "");
  await review.locator("#password").fill(admin);
  await review.locator("#fetch").click();
  await review.getByText(/已读取 1 份/).waitFor();
  assert(
    !(await review.evaluate(
      (s) => JSON.stringify(localStorage).includes(s),
      admin,
    )),
  );
  assert.equal(await review.locator("tbody tr").count(), 1);
  await review.locator("#codes").fill(encoded);
  await review.locator("#import").click();
  assert.equal(
    await review.locator("#summary strong").first().textContent(),
    "1 份",
  );
  await review.locator("#disconnect").click();
  assert.equal(
    await review.locator("#summary strong").first().textContent(),
    "1 份",
  );
  await review.close();
  await p.locator("#noteAllow").tap();
  await p.locator("#notePause").tap();
  await close();
  await tap("接着调");
  await tap("下一题");
  await seen("2 / 35");
  assert.equal((await data()).best.M06.counts[0], 1);
  await book();
  assert.equal((await copy()).split("#")[1], v[0]);
  await p.locator("#noteDelete").tap();
  await p.locator("#noteErase").tap();
  await p.getByText("小记已清除", { exact: false }).waitFor();
  assert.deepEqual(await readRemote(), []);
  assert.equal(await p.evaluate((k) => localStorage.getItem(k), logKey), null);
  const old = (await data()).best;
  await p.reload();
  await seen("2 / 35");
  assert.deepEqual((await data()).best, old);
  await book();
  assert(!(await p.locator("#noteCopy").isVisible()));
  await p.locator("#notePause").tap();
  assert(await p.locator("#noteCopy").isVisible());
  assert.notEqual(
    decodeReport((await copy()).split("#")[1], ids).id,
    decodeReport(v[0], ids).id,
  );
  assert.deepEqual(await readRemote(), []);
  await p.close();
  console.log(
    "opt-in, offline retry, protected dashboard, pause, revoke and deletion passed",
  );
}
async function otherTab() {
  const { p, book, report, tap, dip, close, seen, copy } = await game(
    root,
    390,
    844,
  );
  await book();
  const before = await report();
  const priorCode = (await copy()).split("#")[1];
  const opened = await p.context().newPage();
  watch(opened);
  await opened.goto(root);
  await opened.waitForFunction(() => !document.getElementById("opening"));
  await p.waitForFunction(
    ({ key, priorCode }) =>
      JSON.parse(localStorage.getItem(key)).report !== priorCode,
    { key: logKey, priorCode },
  );
  const updated = decodeReport((await copy()).split("#")[1], ids);
  assert(updated.revision > before.revision);
  assert.equal(updated.id, before.id);
  assert.equal(Object.keys(updated.cards).length, 2);
  await p.locator("#noteDelete").tap();
  await p.locator("#noteErase").tap();
  await p.getByText("小记已清除", { exact: false }).waitFor();
  await opened.reload();
  await opened.waitForFunction(() => !document.getElementById("opening"));
  assert.equal(
    await opened.evaluate((k) => localStorage.getItem(k), logKey),
    null,
  );
  await opened.close();
  await close();
  await tap("石绿");
  await dip();
  await tap("给妈妈瞧瞧");
  await seen("接着调");
  assert.equal(await p.evaluate((k) => localStorage.getItem(k), logKey), null);
  await p.close();
  console.log("same-browser tab totals and deletion passed");
}
async function blockedStorage() {
  const { p, book, tap, dip, seen, copy } = await game(root, 360, 660, true);
  await tap("朱砂");
  await dip();
  await tap("给妈妈瞧瞧");
  await seen("接着调");
  await book();
  assert((await p.locator("#noteInfo").innerText()).includes("无法保存"));
  assert.equal(
    decodeReport((await copy()).split("#")[1], ids).cards.M06.submitted,
    1,
  );
  await p.close();
  console.log("blocked storage fallback passed");
}
try {
  if (!process.argv.includes("--server-only")) {
    const results = await staticChecks();
    await manage(results);
    await blockedStorage();
    await otherTab();
    await touchChecks();
  }
  if (!process.argv.includes("--static-only")) await automatic();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await Promise.all(
    [service, staticServer].map((s) => new Promise((r) => s.close(r))),
  );
}
