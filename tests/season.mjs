// Play the actual bundle through a touch-capable browser. Read only the
// canvas labels, image geometry and the same persisted state a user gets.
import { chromium } from "playwright-core";
import { readFileSync as read, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { paintingCredit } from "../src/paintingCredits.ts";
import {
  season,
  rootDir,
  progressKey,
  notesKey,
  cases,
  fresh,
} from "./season-deck.mjs";
import { decodeReport, summarize } from "../src/trial/records.ts";
import { Game, mean, pigments, lab } from "../src/core.ts";
import { trialDeck } from "../src/strokeDeck.ts";
import { recipeOverlap, limits } from "../studio/palette.ts";
import { checkPainting, openPalette } from "./festival-driver.mjs";

const n = season.length,
  sheets = Math.ceil(n / 10),
  shelves = Math.ceil(n / 5);
const counter = (i) => i + " / " + n;
const answers = Object.fromEntries(cases.map((r) => [r.id, r]));
const deck = Object.fromEntries(season.map((r) => [r.id, r]));
const key = progressKey,
  oldKey = "nian.cloak.brush-window.v1";
const dir = resolve(process.env.SEASON_SITE || rootDir + "/site");
const out = resolve(process.env.SEASON_OUT || rootDir + "/check");
mkdirSync(out, { recursive: true });
const base = "http://localhost:7123/drawAnewYear/";
const digest = (buf) => createHash("sha256").update(buf).digest("hex");
const html = read(join(dir, "index.html"), "utf8");
assert(html.includes("妈妈的新衣｜" + n + " 题试玩"));
// qrcode-generator has a GIF encoder with an empty data URI prefix. No
// embedded picture, including an actual GIF payload, belongs in the site.
assert(
  html.length < 350000 &&
    !html.replace('"data:image/gif;base64,"', "").includes("data:image/"),
);
assert(
  !/DANQING_API_KEY|sk-proj-|studio\/vision|api\.openai|\.rgba|\.zip|taps":\[|合成配方/.test(
    html,
  ),
);
for (const r of cases) {
  const img = "silk/" + r.id + "-" + r.jpg.slice(0, 12) + ".jpg";
  assert(html.includes(img), img);
  assert.equal(digest(read(join(dir, img))), r.jpg);
}
const tutorial = read("cloak/T00.jpg");
const tutorialPath = "silk/T00-" + digest(tutorial).slice(0, 12) + ".jpg";
assert(html.includes(tutorialPath), tutorialPath);
assert(read(join(dir, tutorialPath)).equals(tutorial));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const errors = [];
async function start({
  width = 390,
  height = 844,
  mode = "site",
  motion = "reduce",
  legacy,
  failAt,
  initial,
} = {}) {
  const p = await browser.newPage({
    viewport: { width, height },
    hasTouch: true,
    deviceScaleFactor: 1.5,
    reducedMotion: motion,
  });
  p.setDefaultTimeout(20000);
  p.on("pageerror", (err) => {
    errors.push(err.message);
    console.error(err.message);
  });
  const loads = [];
  let dropped = false;
  await p.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith(base)) {
      errors.push("unexpected " + url);
      return route.abort();
    }
    const path = url.slice(base.length).split("?")[0];
    if (path === "" || path === "index.html")
      return route.fulfill({
        contentType: "text/html",
        body: mode === "offline" ? read(rootDir + "/index.html") : html,
      });
    if (!/^silk\/[A-Z]\d\d-[\da-f]{12}\.jpg$/.test(path)) {
      errors.push(path);
      return route.abort();
    }
    loads.push(path);
    if (!dropped && failAt === loads.length) {
      dropped = true;
      return route.abort();
    }
    return route.fulfill({
      contentType: "image/jpeg",
      body: read(join(dir, path)),
    });
  });
  await p.addInitScript(
    ({ key, oldKey, legacy, initial }) => {
      // Old in-progress games predate the tutorial flag.
      if (!initial) localStorage.setItem(key + ".guide", "1");
      if (legacy && !localStorage.getItem(oldKey))
        localStorage.setItem(oldKey, legacy);
      if (initial && !localStorage.getItem(key))
        localStorage.setItem(key, initial);
      window.lines = {};
      window.pictures = [];
      const proto = CanvasRenderingContext2D.prototype,
        reset = proto.setTransform,
        paint = proto.fillText,
        arc = proto.arc,
        draw = proto.drawImage;
      proto.setTransform = function (...a) {
        if (this.canvas.isConnected) {
          window.lines = {};
          window.pictures = [];
          window.rings = [];
        }
        return reset.call(this, ...a);
      };
      proto.fillText = function (t, x, y, ...a) {
        if (this.canvas.isConnected) {
          const m = this.getTransform(),
            pos = m.transformPoint({ x, y });
          window.lines[t] = {
            x: pos.x / devicePixelRatio,
            y: pos.y / devicePixelRatio,
            w: (this.measureText(t).width * m.a) / devicePixelRatio,
            font: this.font,
          };
        }
        return paint.call(this, t, x, y, ...a);
      };
      proto.arc = function (x, y, r, ...a) {
        if (this.canvas.isConnected && window.pictures.length === 1) {
          const m = this.getTransform(),
            at = m.transformPoint({ x, y });
          window.rings.push(
            [at.x, at.y, r * m.a].map((v) => v / devicePixelRatio),
          );
        }
        return arc.call(this, x, y, r, ...a);
      };
      proto.drawImage = function (img, ...a) {
        if (img instanceof HTMLImageElement && this.canvas.isConnected) {
          window.firstPainting ??= new WeakRef(img);
          const [x, y, w, h] = a.slice(-4),
            m = this.getTransform(),
            at = m.transformPoint({ x, y });
          window.pictures.push({
            src: img.src.slice(0, 80),
            size: [img.naturalWidth, img.naturalHeight],
            args: a,
            frame: [at.x, at.y, w * m.a, h * m.d].map(
              (v) => v / devicePixelRatio,
            ),
          });
        }
        return draw.call(this, img, ...a);
      };
    },
    { key, oldKey, legacy, initial },
  );
  const words = () => p.evaluate(() => window.lines);
  const seen = async (t) => {
    try {
      await p.waitForFunction((t) => !!window.lines[t], t, { timeout: 8500 });
    } catch {
      assert.fail(
        "missing " +
          t +
          " in " +
          JSON.stringify(Object.keys(await words())) +
          " / " +
          errors,
      );
    }
  };
  const point = async (t) => {
    const loc = (await words())[t];
    assert(loc, "missing control " + t);
    return loc;
  };
  const tap = async (t) => {
    const { x, y } = await point(t);
    await p.touchscreen.tap(x, y);
  };
  const status = () =>
    p.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
  const shot = async (label) =>
    p.screenshot({ path: join(out, label + ".jpg"), quality: 90 });
  const layout = async () => {
    const all = await words(),
      a = all["朱砂"],
      b = all["石青"],
      s = (b.x - a.x) / 262.5;
    return { x: a.x + (241 - 43.75) * s, y: a.y + (101 - 262) * s, s };
  };
  const dip = async () => {
    const { x, y } = await layout();
    await p.touchscreen.tap(x, y);
  };
  const swipe = async () => {
    const { x, y, s } = await layout();
    await p.mouse.move(x - 40 * s, y);
    await p.mouse.down();
    for (const d of [60, -60, 60, -60])
      await p.mouse.move(x + d * s, y, { steps: 2 });
    await p.mouse.up();
  };
  const stroke = async (steps, swipes = []) => {
    const { x, y } = await layout();
    let index = -1;
    for (const [j, i] of steps.entries()) {
      if (i !== index) {
        await tap(pigments[i]);
        index = i;
      }
      if (swipes.includes(j + 1)) await swipe();
      else await p.touchscreen.tap(x, y);
    }
  };
  const checkWidth = async () => {
    for (const [t, b] of Object.entries(await words())) {
      assert(
        b.x - b.w / 2 >= -1 &&
          b.x + b.w / 2 <= p.viewportSize().width + 1 &&
          b.y > 0 &&
          b.y < p.viewportSize().height,
        "overflow: " + t + " " + JSON.stringify(b),
      );
    }
  };
  await p.goto(base + "?test=" + n, { timeout: 65000 });
  if (failAt === 1) {
    const button = p.locator("#opening");
    await p.getByText("画卷没打开，点这里重试", { exact: true }).waitFor();
    await button.tap();
  }
  return {
    p,
    tap,
    point,
    seen,
    words,
    status,
    shot,
    loads,
    dip,
    swipe,
    stroke,
    layout,
    checkWidth,
  };
}

function checkCredit(lines, id) {
  const { byline, collection, full } = paintingCredit(id);
  assert(
    lines[full] || lines[byline]?.y < lines[collection]?.y,
    id + " " + full,
  );
}

async function checkOriginal(view, art, img, inProgress = false) {
  await view.tap("看原画  ⤢");
  const back = "《" + art.title + "》原图　点按返回";
  await view.seen(back);
  const lines = await view.words();
  checkCredit(lines, art.id);
  await view.checkWidth();
  const [full] = await view.p.evaluate(() => window.pictures);
  assert.equal(full.args.length, 4);
  assert.equal(full.src, img.src);
  const gap = lines[back].y - full.frame[1] - full.frame[3];
  assert(gap >= 16 && gap <= 26, art.id + " 画名距画底 " + gap);
  const hint = lines["滑动画面，放大细看"];
  if (hint) {
    const { full: credit } = paintingCredit(art.id);
    const rows = lines[credit] ? 1 : 2;
    assert(Math.abs(hint.y - lines[back].y - rows * 22 - 20) <= 1);
  }
  if (inProgress || ["R89", "M07", "Y10", "N09"].includes(art.id)) {
    const { p } = view;
    await view.seen("滑动画面，放大细看");
    const [x, y, w, h] = full.frame;
    const before = await view.status();
    await p.mouse.move(x + w * 0.5, y + h * 0.5);
    await p.mouse.down();
    for (const [u, v] of [
      [0, 0],
      [1, 1],
      [0.91, 0.36],
    ]) {
      await p.mouse.move(x + w * u, y + h * v);
      const { lens, rings } = await p.evaluate(() => ({
        lens: window.pictures[1],
        rings: window.rings,
      }));
      assert.equal(lens.src, full.src);
      const [sx, sy, sw, sh] = lens.args;
      assert(
        sx >= 0 &&
          sy >= 0 &&
          sx + sw <= art.w + 1e-6 &&
          sy + sh <= art.h + 1e-6,
      );
      assert(lens.frame[2] / sw > w / art.w);
      // Verify the visible rings and drawImage mapping, including clipped
      // source rectangles at the corners, independently of layout helpers.
      const [px, py, sample] = rings[0],
        [cx, cy, radius] = rings.at(-1);
      const [dx, dy, dw, dh] = lens.frame;
      assert(Math.abs(px - x - w * u) < 1 && Math.abs(py - y - h * v) < 1);
      assert(
        Math.abs(dx + ((((px - x) * art.w) / w - sx) * dw) / sw - cx) < 0.1,
      );
      assert(
        Math.abs(dy + ((((py - y) * art.h) / h - sy) * dh) / sh - cy) < 0.1,
      );
      assert(Math.abs((((sample * art.w) / w) * dw) / sw - radius) < 0.1);
      assert(
        sx <= u * art.w &&
          sx + sw >= u * art.w - 1 &&
          sy <= v * art.h &&
          sy + sh >= v * art.h - 1,
      );
    }
    if (art.id === "R89") await view.shot("R89-inscription");
    await p.mouse.up();
    await view.seen(back);
    assert.equal(await p.evaluate(() => window.pictures.length), 1);
    assert.deepEqual(await view.status(), before);
    // A small finger wobble is still a tap and returns to the same dish.
    await p.mouse.move(x + w * 0.5, y + h * 0.5);
    await p.mouse.down();
    await p.mouse.move(x + w * 0.5 + 2, y + h * 0.5);
    await p.mouse.up();
    await view.seen("看原画  ⤢");
    return;
  }
  if (art.id === "X05")
    await view.shot("X05-original-" + view.p.viewportSize().width);
  await view.tap(back);
  await view.seen("看原画  ⤢");
}

async function playAll() {
  const view = await start();
  const { p, tap, seen, words, status, shot, loads, stroke, dip, checkWidth } =
    view;
  const played = [];
  for (const [i] of cases.entries()) {
    const counter = i + 1 + " / " + n;
    await seen(counter);
    await seen("点击调色");
    const id = (await status()).id;
    const art = deck[id],
      part = art.parts[0],
      solution = answers[id];
    assert(!played.includes(id));
    if (i) {
      const prev = answers[played.at(-1)];
      const delta = Math.hypot(
        ...lab(prev.color).map((v, j) => v - lab(solution.color)[j]),
      );
      assert(delta >= limits.neighborDistance);
      assert(
        recipeOverlap(
          prev.taps.map((t) => pigments[t]),
          solution.taps.map((t) => pigments[t]),
        ) <= limits.neighborOverlap,
      );
    }
    const [opening] = await p.evaluate(() => window.pictures);
    if (i === 2) {
      // The first JPEG can be several megapixels. The input handlers and
      // theme previews should not pin it for the rest of the session.
      const session = await p.context().newCDPSession(p);
      await session.send("HeapProfiler.collectGarbage");
      await session.detach();
      assert(
        await p.evaluate(() => !window.firstPainting.deref()),
        "换题后应释放首图",
      );
    }
    assert(
      opening.src.endsWith("/" + id + "-" + solution.jpg.slice(0, 12) + ".jpg"),
    );
    await seen("《" + art.title + "》");
    const { byline, full: source } = paintingCredit(id);
    const openingText = await words();
    checkCredit(openingText, id);
    if (["R70", "R75", "R89"].includes(id)) {
      assert(byline.includes("款署周培春"));
      const label = openingText[source] ?? openingText[byline];
      assert(label.font.includes("14px"), label.font);
    }
    checkPainting(openingText, part.name);
    await checkWidth();
    if (!i) {
      await shot("first-painting");
      const [x, y, w, h] = opening.frame;
      await p.touchscreen.tap(x + 0.05 * w, y + 0.05 * h);
    } else if (i === 1) {
      await tap("点击调色");
    } else {
      // Touch the garment in the rendered crop.
      const [x, y, w, h] = opening.frame;
      const [sx, sy, sw, sh] =
        opening.args.length === 8 ? opening.args : [0, 0, ...opening.size];
      const { x: u, y: v } = part;
      await p.touchscreen.tap(x + ((u - sx) * w) / sw, y + ((v - sy) * h) / sh);
    }
    await seen("“" + art.question + "”");
    await seen("待染的" + part.name.slice(2));
    await seen("先选一种颜料");
    assert(!(await words())["1"]);
    assert(!(await status()).best[id]);
    await checkWidth();
    const [img] = await p.evaluate(() => window.pictures);
    assert(
      img.src.endsWith("/" + id + "-" + solution.jpg.slice(0, 12) + ".jpg"),
    );
    assert.deepEqual(img.size, [art.w, art.h]);
    assert.deepEqual(img.args.slice(0, 4), art.focus);
    if (!i) {
      assert(loads.length <= 2);
      await tap("下一题");
      await seen(counter);
      await tap("朱砂");
      await seen("每笔一份，长短都一样");
      await tap("石绿");
      await tap("藤黄");
      await seen("待染的" + part.name.slice(2));
      assert(!(await words())["1"]);
      await dip();
      await dip();
      await seen("2");
      await tap("石青");
      await seen("2");
      await seen("目标色");
      await seen("下一笔");
      const labels = Object.keys(await words());
      assert(!labels.some((t) => /^(原色$|我的$|试添)/.test(t)));
      await checkOriginal(view, art, img, true);
      await seen("2");
      await tap("下一题");
      await seen(counter);
      assert(!(await status()).best[id]);
      await tap("重调");
      await seen("先选一种颜料");
      assert(!(await words())["2"]);
    }
    if (!fresh || ["N06", "R70", "R90", "L07"].includes(id))
      await shot(id + "-first");
    await checkOriginal(view, art, img);
    // Cross the old six-stroke boundary with long passes on the first card.
    await stroke(solution.taps, i === 0 ? [6, 7] : []);
    await seen("我的" + part.name.slice(2));
    await tap("给妈妈瞧瞧");
    await seen("完全契合");
    await seen("《" + art.title + "》");
    await seen(source);
    await seen(solution.score.toFixed(1) + "%");
    await seen(art.success);
    for (const line of art.note.split("\n")) await seen(line);
    await checkWidth();
    if (!fresh || ["N06", "R70", "R90", "L07"].includes(id))
      await shot(id + "-result");
    const best = (await status()).best[id];
    assert.equal(best.rating, solution.score);
    const counts = pigments.map(() => 0);
    for (const pigment of solution.taps) counts[pigment]++;
    assert.deepEqual(best.counts, counts);
    assert.deepEqual(best.contacts, counts);
    assert.equal((await status()).saved.length, i);
    await tap("收入丹青谱");
    await seen("已收入丹青谱");
    assert.equal((await status()).saved.length, i + 1);
    played.push(id);
    console.log(i + 1, id, part.name, solution.taps.length, solution.score);
    await tap(i === n - 1 ? "看成绩单" : "下一题");
  }
  assert.equal(new Set(loads).size, n);
  assert.equal(played.length, n);
  const summary =
    "平均契合度 " +
    mean(cases.map((a) => a.score)).toFixed(1) +
    "%　·　" +
    n +
    " 件完全契合";
  await seen(summary);
  await seen("新衣齐了，过年啦！");
  for (let i = 0; i < sheets; i++) {
    await seen(i + 1 + " / " + sheets);
    await checkWidth();
    await shot("scores-" + (i + 1));
    for (const id of played.slice(10 * i, 10 * i + 10))
      await seen(deck[id].parts[0].name);
    if (i < sheets - 1) await tap("下一页");
  }
  const last = played.at(-1);
  await tap(deck[last].parts[0].name);
  await seen(paintingCredit(last).full);
  await tap("看成绩单");
  await seen(sheets + " / " + sheets);
  await tap("上一页");
  await seen(sheets - 1 + " / " + sheets);
  await tap("丹青谱");
  await seen("已点亮 " + n + " 幅");
  for (let i = 0; i < shelves; i++) {
    await seen(i + 1 + " / " + shelves);
    await checkWidth();
    for (const id of played
      .slice()
      .reverse()
      .slice(5 * i, 5 * i + 5))
      await seen(deck[id].title + " · " + deck[id].parts[0].name);
    if (!i || i === shelves - 1) await shot("shelf-" + i);
    if (i < shelves - 1) await tap("下一页");
  }
  await tap("上一页");
  await seen(shelves - 1 + " / " + shelves);
  await tap("返回");
  await seen(sheets - 1 + " / " + sheets);
  await p.reload();
  await seen(summary);
  await seen("新衣齐了，过年啦！");
  const code = await p.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)).report,
    notesKey,
  );
  const report = decodeReport(code, new Set(played));
  const stats = summarize([report]);
  assert.equal(report.firstDepth, n);
  assert.deepEqual(report.depths, [0, 0, 0, 0, 1]);
  assert.equal(report.returningPlayer, false);
  assert.equal(stats.firstCount, 1);
  assert.equal(stats.counts.started, n + 1);
  assert.equal(stats.counts.submitted, n);
  assert.equal(stats.counts.saved, n);
  assert.equal(stats.counts.cleared, 1);
  assert.equal(stats.counts.skipped, 0);
  assert.equal(stats.counts.near, 0);
  for (const id of played) {
    assert.equal(stats.cards[id].retries, 0);
    assert.equal(stats.cards[id].saved, 1);
    assert.equal(stats.cards[id].views, 1);
  }
  console.log(
    "小记与逐题动作核对通过，首次试玩、交卷、收藏各 " + n + " 次，重调 1 次",
  );
  assert.deepEqual(
    (await status()).saved.map((r) => r.id),
    played.toReversed(),
  );
  console.log(
    "收藏刷新与 " + sheets + " 页成绩单、" + shelves + " 页丹青谱通过",
    summary,
  );
  await p.close();
}
function history(legacy = false, missing = []) {
  const quests = legacy ? trialDeck() : season;
  const solutions = legacy
    ? JSON.parse(read("tests/stroke-candidates.json", "utf8"))
    : cases;
  let value = "";
  const game = new Game(
    { read: () => value, write: (data) => (value = data) },
    quests,
  );
  while (!game.finished) {
    const r = solutions.find((a) => a.id === game.art.id);
    for (const i of r.taps) game.add(i);
    game.confirm();
    if (!missing.includes(r.id)) game.collect();
    game.advance();
  }
  return value;
}
async function otherChecks() {
  const legacy = history(true);
  const v = await start({
    width: 320,
    height: 568,
    legacy,
    failAt: 1,
    motion: "no-preference",
  });
  const first = fresh ? 1 : 2;
  await v.seen(counter(first));
  await v.checkWidth();
  await openPalette(v);
  const save = await v.status();
  const [img] = await v.p.evaluate(() => window.pictures);
  await checkOriginal(v, deck[save.id], img);
  if (fresh) {
    assert.deepEqual(save.saved, []);
    assert.deepEqual(save.best, {});
  } else {
    assert.equal(save.saved[0].id, "L01");
    assert.equal(save.saved.length, 1);
    await v.tap("丹青谱");
    await v.seen("本辑 1 / 35 件　·　旧藏 9 件");
    await v.seen("仕女与侍女 · 朱红披风");
    await v.seen("旧藏");
    await v.shot("old-320");
    await v.tap("下一页");
    await v.seen("2 / 2");
    await v.checkWidth();
    await v.tap("返回");
  }
  const { x, y, s } = await v.layout();
  await v.tap("下一题");
  await v.seen(counter(first));
  await v.tap("藤黄");
  await v.dip();
  await v.dip();
  await v.seen("2");
  await v.p.touchscreen.tap(x - 78 * s, y - 48 * s);
  await v.seen("2");
  await v.tap("石青");
  await v.seen("2");
  await v.swipe();
  await v.seen("1");
  await v.seen("2");
  await v.tap("重调");
  await v.seen("先选一种颜料");
  await v.stroke([0]);
  await v.tap("给妈妈瞧瞧");
  await v.seen("接着调");
  await v.seen("契合度达到 99%，就能收入丹青谱");
  await v.p.waitForTimeout(930);
  await v.checkWidth();
  await v.shot("miss-320");
  await v.tap("接着调");
  await v.seen("1");
  await v.seen("我的" + deck[save.id].parts[0].name.slice(2));
  await v.seen("每笔一份，长短都一样");
  await v.tap("重调");
  await v.seen("先选一种颜料");
  await v.tap("下一题");
  await v.seen(counter(first + 1));
  const advanced = await v.status();
  assert.notEqual(advanced.id, save.id);
  assert.equal(Object.keys(advanced.best).length, first);
  await v.p.reload();
  await v.seen(counter(first + 1));
  assert.deepEqual((await v.status()).best, advanced.best);
  assert.equal(
    await v.p.evaluate((k) => localStorage.getItem(k), oldKey),
    legacy,
  );
  await v.p.close();
  console.log("320×568 断网重试、存档隔离、长划、重调、提交与跳过通过");
  const pending = ["L03", "L04", "Y10"];
  const q = await start({
    width: 375,
    height: 720,
    initial: history(false, pending),
    failAt: 2,
  });
  await q.seen("已藏 " + (n - pending.length));
  const visited = [];
  for (let i = 0; i < 3; i++) {
    await openPalette(q);
    const state = await q.status(),
      id = state.id;
    assert(pending.includes(id) && !visited.includes(id));
    visited.push(id);
    const label = i === 2 ? "看成绩单" : "下一题";
    await q.tap(label);
  }
  await q.seen("继续染衣");
  await q.shot("repeat");
  await q.tap("继续染衣");
  await q.seen("已藏 " + (n - pending.length));
  assert(pending.includes((await q.status()).id));
  await q.p.close();
  console.log("仅重抽未收的三道，预载失败可恢复", visited);
  for (const [width, height] of [
    [360, 640],
    [390, 844],
    [430, 932],
    [900, 520],
    [1200, 820],
  ]) {
    const view = await start({
      width,
      height,
      mode: width === 430 ? "offline" : "site",
      motion: "no-preference",
    });
    await openPalette(view);
    await view.checkWidth();
    if (width === 430) assert.equal(view.loads.length, 0);
    const card = deck[(await view.status()).id];
    await view.shot("phone-" + width);
    await view.stroke(answers[card.id].taps);
    await view.tap("给妈妈瞧瞧");
    await view.seen("完全契合");
    await view.p.waitForTimeout(1180);
    await view.checkWidth();
    await view.shot("stamp-" + width);
    await view.tap("收入丹青谱");
    await view.seen("已收入丹青谱");
    await view.tap("下一题");
    await view.seen(counter(2));
    await view.p.close();
    console.log(width, height, "选色、落笔、盖印、收藏、下一题通过");
  }
}
try {
  if (!process.argv.includes("--more")) await playAll();
  if (!process.argv.includes("--all-cards")) await otherChecks();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
