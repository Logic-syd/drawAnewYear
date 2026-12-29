// Load the exact game.js and art from the deliverable. This is a local wx
// interface harness with Chromium rendering, not real device certification.
import { chromium } from "playwright-core";
import {
  readFileSync as file,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync as write,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";
import { paintingCredit } from "../src/paintingCredits.ts";
import { season } from "../cloak/season.mjs";
import { pigments } from "../src/core.ts";
import {
  drive,
  fixedDay,
  ids,
  key,
  logKey,
  dayKey,
  near,
  openPalette,
  recoveredCounts,
} from "./festival-driver.mjs";
import { decodeReport } from "../src/trial/records.ts";
const dir = resolve(process.env.WX_PROJECT || "web/season/wechat");
const out = resolve(process.env.WX_OUT || "web/season/mini-check");
mkdirSync(out, { recursive: true });
const zip = unzipSync(
  file(process.env.WX_ARCHIVE || "web/season/mama-35-wechat.zip"),
);
const read = (name) => Buffer.from(zip[name]);
const json = (name) => JSON.parse(read(name));
const cfg = json("project.config.json");
const manifest = json("wechat-packages.json");
const game = json("minigame/game.json");
let bundle = read("minigame/game.js").toString("utf8");
const answers = JSON.parse(file("tests/season-recipes.json", "utf8"));
const group = {};
assert.equal(cfg.compileType, "game");
assert.equal(cfg.miniprogramRoot, "minigame/");
assert.equal(game.deviceOrientation, "portrait");
assert.equal(game.showStatusBar, false);
assert.equal(game.subpackages.length, manifest.groups.length);
assert.equal(manifest.count, 35);
assert.doesNotMatch(
  bundle.replaceAll("nian.cloak.brush-window.v1", ""),
  /\b(?:window\.|document\.|wx.request\(|wx.login\(|wx.uploadFile\(|localStorage|navigator\.|atob\(|btoa\(|URLSearchParams)|data:image|DANQING_|sk-proj-|"taps":\[/,
);
for (const name of Object.keys(zip)) {
  assert.match(
    name,
    /^(?:project\.config\.json|README\.md|wechat-packages\.json|minigame\/(?:LICENSE\.txt|T00\.jpg|game\.jso?n?|silk\d+\/(?:game\.js|[A-Z]\d\d\.jpg)))$/,
  );
  assert(file(join(dir, name)).equals(read(name)), name);
}
// A new allocation can leave an earlier copy of a painting in another
// subpackage even though the clean ZIP is correct.
assert.deepEqual(
  readdirSync(join(dir, "minigame"), { recursive: true })
    .map((name) => "minigame/" + name.replaceAll("\\", "/"))
    .filter((name) =>
      /^minigame\/silk\d+\/(?:[A-Z]\d\d\.jpg|game\.js)$/.test(name),
    )
    .sort(),
  Object.keys(zip)
    .filter((name) => name.startsWith("minigame/silk"))
    .sort(),
);
for (const { name, root } of game.subpackages) {
  assert.equal(root, name + "/");
  const pkg = manifest.groups.find((b) => b.name === name);
  const prefix = "minigame/" + root;
  assert(pkg.ids.length > 0 && pkg.bytes < 2 * 1024 * 1024);
  assert(read(prefix + "game.js").length > 0);
  let bytes = read(prefix + "game.js").length;
  for (const id of pkg.ids) {
    assert(!group[id] && ids.has(id));
    group[id] = name;
    const image = read(prefix + id + ".jpg");
    assert(file("cloak/season/" + id + ".jpg").equals(image));
    bytes += image.length;
  }
  assert.equal(bytes, pkg.bytes);
}
assert.equal(Object.keys(group).length, 35);
assert(file("cloak/T00.jpg").equals(read("minigame/T00.jpg")));
assert.equal(Object.keys(zip).filter((k) => k.endsWith(".jpg")).length, 36);
assert.equal(
  manifest.totalBytes,
  Object.keys(zip)
    .filter((n) => n.startsWith("minigame/"))
    .reduce((s, n) => s + zip[n].length, 0),
);
assert.equal(
  manifest.mainBytes + manifest.groups.reduce((s, b) => s + b.bytes, 0),
  manifest.totalBytes,
);
assert(
  manifest.mainBytes < 2 * 1024 * 1024 &&
    manifest.totalBytes < 20 * 1024 * 1024,
);
console.log(
  "打包白名单、35 张原画及主包教学图、分包入口与字节数通过",
  manifest.mainBytes,
  manifest.groups.map((b) => b.bytes),
  manifest.totalBytes,
);

if (process.argv.includes("--compile")) {
  // Only write files from the exact archive whitelist checked above. This
  // keeps extra editor settings or older art out of the compiler input.
  const tmp = mkdtempSync(join(tmpdir(), "nian-wechat-"));
  try {
    const project = join(tmp, "app"),
      target = join(tmp, "compiled.js");
    for (const name of Object.keys(zip)) {
      const path = join(project, name);
      mkdirSync(dirname(path), { recursive: true });
      write(path, read(name));
    }
    execFileSync(
      process.execPath,
      [resolve("tests/wechat-compile.cjs"), project, target],
      {
        cwd: tmp,
        stdio: "inherit",
      },
    );
    bundle = file(target, "utf8");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const chrome = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const errors = [];
const origin = "https://wx-game.test/";
function install({
  first,
  groups,
  query,
  failed,
  blocked,
  album,
  initial,
  now,
  dpr,
  noShare,
}) {
  const random = Math.random;
  let j = 34;
  Math.random = () => (j > 0 ? (j-- === first ? 0 : 0.9999) : random());
  window.now = now;
  Date.now = () => window.now;
  const s = (window.state = {
    calls: [],
    loaded: [],
    images: [],
    initial,
    query,
    saved: null,
    post: null,
    clipboard: null,
    preview: null,
    files: {},
    album,
    failed,
    events: {},
    notifications: [],
    chooseIndex: -1,
    confirm: true,
    blocked,
    top: 60,
    bottom: 29,
  });
  const can = [],
    proto = CanvasRenderingContext2D.prototype,
    reset = proto.setTransform,
    paint = proto.fillText;
  window.lines = {};
  proto.setTransform = function (...args) {
    if (this.canvas === can[1]) window.lines = {};
    return reset.apply(this, args);
  };
  proto.fillText = function (t, x, y, ...a) {
    if (this.canvas === can[1]) {
      const m = this.getTransform(),
        pt = m.transformPoint({ x, y });
      window.lines[t] = {
        x: pt.x / dpr,
        y: pt.y / dpr + s.top,
        w: Math.abs((this.measureText(t).width * m.a) / dpr),
      };
    }
    return paint.call(this, t, x, y, ...a);
  };
  const wx = (window.wx = {
    createCanvas() {
      const canvas = document.createElement("canvas");
      if (!can.length) {
        canvas.style.cssText = "display:block;width:100vw;height:100vh";
        document.body.append(canvas);
      }
      can.push(canvas);
      canvas.toTempFilePathSync = function (args) {
        if (s.failExport) throw Error("temp path");
        const path =
          "wxfile://tmp/card-" + Object.keys(s.files).length + ".png";
        if (
          this.width !== args.width ||
          this.height !== args.height ||
          args.fileType !== "png"
        )
          throw Error("wrong temp image options");
        s.files[path] = this.toDataURL();
        return path;
      };
      return canvas;
    },
    createImage() {
      const image = new Image();
      const prop = Object.getOwnPropertyDescriptor(
        HTMLImageElement.prototype,
        "src",
      );
      Object.defineProperty(image, "src", {
        get() {
          return prop.get.call(this);
        },
        set(path) {
          const pack = path.split("/")[0];
          if (path !== "T00.jpg" && !s.loaded.includes(pack))
            throw Error("图像请求早于分包加载 " + path);
          s.images.push(path);
          if (
            s.failed === "image" ||
            (s.failed === "lesson" && path === "T00.jpg")
          ) {
            s.failed = "";
            setTimeout(() => image.onerror(), 0);
          } else prop.set.call(this, path);
        },
      });
      return image;
    },
    loadSubpackage({ name, success, fail, complete }) {
      if (!groups.includes(name)) throw Error("bad package");
      s.calls.push(name);
      let update;
      setTimeout(() => {
        update?.({ progress: 50 });
        if (s.failed === "package") {
          s.failed = "";
          fail({ errMsg: "offline" });
        } else {
          s.loaded.push(name);
          success();
        }
        complete();
      }, 1);
      return {
        onProgressUpdate(fn) {
          update = fn;
        },
      };
    },
    getStorageSync(k) {
      if (s.blocked) throw Error("blocked");
      return s.initial[k] ?? "";
    },
    setStorageSync(k, v) {
      if (s.blocked) throw Error("blocked");
      s.initial[k] = v;
    },
    removeStorageSync(k) {
      delete s.initial[k];
    },
    getLaunchOptionsSync() {
      return { query: s.query };
    },
    getWindowInfo() {
      return {
        pixelRatio: dpr,
        windowWidth: innerWidth,
        windowHeight: innerHeight,
        safeArea: { top: 28, bottom: innerHeight - s.bottom },
      };
    },
    getMenuButtonBoundingClientRect() {
      return { bottom: s.top - 4 };
    },
    showShareMenu(args) {
      s.menu = args;
    },
    shareAppMessage(args) {
      s.post = args;
    },
    saveImageToPhotosAlbum({ filePath, fail, success }) {
      if (s.album !== "ok") return fail({ errMsg: s.album });
      s.saved = filePath;
      success();
    },
    previewImage({ current, success }) {
      s.preview = current;
      success();
    },
    showActionSheet({ itemList, success }) {
      s.choices = itemList;
      if (s.chooseIndex >= 0) success({ tapIndex: s.chooseIndex });
    },
    showModal({ success }) {
      success({ confirm: s.confirm });
    },
    setClipboardData({ data, success }) {
      s.clipboard = data;
      success?.();
    },
    showToast({ title }) {
      s.notifications.push(title);
    },
  });
  for (const method of [
    "onShow",
    "onHide",
    "onWindowResize",
    "onTouchStart",
    "onTouchMove",
    "onTouchEnd",
    "onTouchCancel",
    "onShareAppMessage",
    "onShareTimeline",
  ])
    wx[method] = (fn) => {
      s.events[method] = fn;
    };
  if (noShare) {
    delete wx.shareAppMessage;
    delete wx.onShareTimeline;
  }
  window.touch = (method, x = 0, y = 0, id = 1) =>
    s.events["onTouch" + method]({
      changedTouches: [{ identifier: id, clientX: x, clientY: y }],
    });
  window.tapAt = (x, y) => {
    window.touch("Start", x, y);
    window.touch("End", x, y);
  };
  window.pressLabel = (t) => {
    const a = window.lines[t];
    if (!a) throw Error("missing " + t + " in " + Object.keys(window.lines));
    window.tapAt(a.x, a.y);
  };
}
async function run({
  width = 375,
  height = 812,
  dpr = 1.5,
  first = "M06",
  query = {},
  initial = {},
  failed = "",
  blocked = false,
  album = "ok",
  noShare = false,
  onlySaved = false,
  returning = true,
} = {}) {
  const p = await chrome.newPage({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(7500);
  p.on("pageerror", (err) => {
    errors.push(err.message);
    console.error(err.message);
  });
  await p.route("**/*", (route) => {
    const url = route.request().url();
    if (url === origin)
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta charset="utf-8"><style>body{margin:0}</style><body></body>',
      });
    const name = "minigame/" + url.slice(origin.length);
    if (!url.startsWith(origin) || !name.endsWith(".jpg") || !zip[name]) {
      errors.push(url);
      return route.abort();
    }
    return route.fulfill({ contentType: "image/jpeg", body: read(name) });
  });
  await p.goto(origin);
  await p.evaluate(install, {
    groups: game.subpackages.map((b) => b.name),
    first: season.findIndex((a) => a.id === first),
    query,
    failed,
    blocked,
    album,
    initial: returning ? { [key + ".guide"]: "1", ...initial } : initial,
    now: fixedDay,
    dpr,
    noShare,
  });
  // No browser conveniences are visible to the bundle, including the methods
  // used by the web share sheet, receipt encoding and game storage.
  await p.evaluate((code) => {
    const unavailable = [
      "window",
      "document",
      "navigator",
      "Image",
      "crypto",
      "matchMedia",
      "location",
      "localStorage",
      "atob",
      "btoa",
      "URL",
      "URLSearchParams",
      "fetch",
      "history",
      "XMLHttpRequest",
    ];
    Function("wx", ...unavailable, code)(window.wx);
  }, bundle);
  const v = drive(
    p,
    out,
    (x, y) => p.evaluate(([x, y]) => window.tapAt(x, y), [x, y]),
    (key) => p.evaluate((k) => window.state.initial[k], key),
  );
  if (failed === "image" || failed === "package")
    await v.seen("画卷没打开，点这里重试");
  else if (onlySaved) await v.seen("晒我的年签");
  else if (
    !returning &&
    !initial[key + ".guide"] &&
    !query.challenge &&
    !failed
  )
    await v.seen("跳过教学");
  else await openPalette(v);
  return v;
}
async function swipe(v) {
  await v.p.evaluate(
    ({ x, y, k }) => {
      window.touch("Start", x - 60 * k, y);
      for (const d of [60, -60, 60]) window.touch("Move", x + d * k, y);
      window.touch("End", x + 60 * k, y);
    },
    await v.layout(),
  );
}
const shotData = async (p, path, name, width, height) => {
  const data = await p.evaluate((path) => window.state.files[path], path);
  const bytes = Buffer.from(data.split(",")[1], "base64");
  assert.equal(bytes.readUInt32BE(16), width);
  assert.equal(bytes.readUInt32BE(20), height);
  write(join(out, name + ".png"), bytes);
};
const runtime = (p) =>
  p.evaluate(() => {
    const {
      calls,
      loaded,
      images,
      menu,
      saved,
      preview,
      post,
      clipboard,
      notifications,
    } = window.state;
    return {
      calls,
      loaded,
      images,
      menu,
      saved,
      preview,
      post,
      clipboard,
      notifications,
    };
  });
async function all() {
  const v = await run({ dpr: 1 });
  const { p, seen, tap, data, shot, report } = v;
  const started = await runtime(p);
  assert.equal(started.loaded.length, 1);
  assert.equal(started.images.length, 1);
  assert.deepEqual(started.menu.menus, ["shareAppMessage", "shareTimeline"]);
  const order = new Set();
  for (let i = 0; i < 35; i++) {
    if (i) await openPalette(v);
    await seen(i + 1 + " / 35");
    const id = (await data()).id;
    assert(!order.has(id));
    order.add(id);
    const { taps, score } = answers.find((r) => r.id === id);
    const a = season.find((a) => a.id === id);
    await seen("“" + a.question + "”");
    assert.equal(
      (await runtime(p)).images.at(-1),
      group[id] + "/" + id + ".jpg",
    );
    await v.bounds();
    if (i === 0) {
      await tap("下一题");
      await seen("1 / 35");
    }
    await tap("看原画  ⤢");
    const back = "《" + a.title + "》原图　点按返回";
    await seen(back);
    const { byline, collection, full } = paintingCredit(id);
    const lines = await v.words();
    assert(
      lines[full] || lines[byline]?.y < lines[collection]?.y,
      id + " " + full,
    );
    await v.bounds();
    if (i === 0) {
      await seen("滑动画面，放大细看");
      const before = await v.data();
      await p.evaluate(() => {
        window.touch("Start", 175, 335);
        window.touch("Move", 155, 310);
      });
      await seen(back);
      await shot("painting-detail");
      await p.evaluate(() => window.touch("Cancel"));
      await seen(back);
      assert.deepEqual(await v.data(), before);
    }
    await tap(back);
    await seen("看原画  ⤢");
    if (i === 0) await shot("ordinary");
    const point = await v.layout();
    await p.evaluate(
      ({ labels, x, y }) => {
        let prev = "";
        for (const name of labels) {
          if (name !== prev) window.pressLabel(name);
          window.tapAt(x, y);
          prev = name;
        }
        window.pressLabel("给妈妈瞧瞧");
      },
      { labels: taps.map((i) => pigments[i]), ...point },
    );
    await seen("完全契合");
    await seen(score.toFixed(1) + "%");
    await seen(a.success);
    await seen(full);
    await v.bounds();
    assert.equal((await data()).best[id].rating, score);
    assert.equal((await data()).saved.length, i);
    await tap("收入丹青谱");
    await seen("已收入丹青谱");
    await tap(i === 34 ? "看成绩单" : "下一题");
    console.log("小游戏", i + 1, id, a.parts[0].name, taps.length, score);
  }
  await seen("新衣齐了，过年啦！");
  await shot("summary");
  const info = await runtime(p);
  assert.equal(new Set(info.loaded).size, manifest.groups.length);
  assert.equal(info.calls.length, manifest.groups.length);
  assert.equal(info.images.length, 35);
  assert.equal(order.size, 35);
  assert.equal((await data()).saved.length, 35);
  const q = await report();
  assert.equal(q.firstDepth, 35);
  assert.equal(q.activity.stamp, 1);
  assert(
    Object.values(q.cards).every(
      (row) => row.submitted === 1 && row.saved === 1,
    ),
  );
  await tap("丹青谱");
  await seen("已点亮 35 幅");
  for (let i = 0; i < 6; i++) await tap("下一页");
  await seen("7 / 7");
  await tap("返回");
  const saved = await p.evaluate(() => window.state.initial);
  await p.close();
  const again = await run({
    initial: saved,
    query: { challenge: "M06", mark: "111" },
    first: "L01",
    onlySaved: true,
  });
  await again.seen("晒我的年签");
  await again.tap("晒我的年签");
  await again.seen("99.3%");
  await again.tap("返回");
  await again.seen("新衣齐了，过年啦！");
  await again.p.close();
  console.log(
    "小游戏全流程 · 35/35 收藏，分包只加载一次，跨进程满册和已收藏同题通过",
  );
}
try {
  if (!process.argv.includes("--features-only")) await all();
  if (!process.argv.includes("--deck-only")) {
    await tutorial();
    await invitations();
    await detour();
    await failures();
  }
  assert.deepEqual(errors, []);
} finally {
  await chrome.close();
}

async function tutorial() {
  const v = await run({ returning: false, width: 320, height: 568 });
  const { p, tap, seen, shot, data } = v;
  assert.deepEqual((await runtime(p)).images, [
    group.M06 + "/M06.jpg",
    "T00.jpg",
  ]);
  const before = await data();
  assert.equal(before.id, "M06");
  await v.bounds();
  await shot("guide-first");
  await tap("点击调色");
  await seen("先蘸朱砂，在碟里轻点两下");
  await tap("朱砂");
  await seen("在碟里轻点两下");
  await seen("每笔一份，长短都一样");
  const selected = await v.words();
  assert(!selected["1"]);
  await v.bounds();
  await swipe(v);
  await seen("再轻点一下");
  assert(!(await v.words())["每笔一份，长短都一样"]);
  await v.dip();
  await seen("换蛤粉，在碟里轻点四下");
  await tap("蛤粉");
  await seen("在碟里轻点四下");
  for (let i = 0; i < 4; i++) await v.dip();
  await seen("再蘸朱砂，在碟里轻点七下");
  await tap("朱砂");
  await seen("在碟里轻点七下");
  for (let i = 0; i < 7; i++) await v.dip();
  await tap("给妈妈瞧瞧");
  await seen("99.2%");
  // The WeChat menu always invites friends to the parked regular question.
  // Check the JPEG drawn into the cover, not just its title and link.
  const { message, sources } = await p.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const draw = proto.drawImage;
    const sources = [];
    proto.drawImage = function (image, ...args) {
      if (image instanceof HTMLImageElement) sources.push(image.src);
      return draw.call(this, image, ...args);
    };
    try {
      return { message: window.state.events.onShareAppMessage(), sources };
    } finally {
      proto.drawImage = draw;
    }
  });
  assert.equal(message.query, "challenge=M06");
  assert.equal(message.title, "妈看中了画里的月蓝外衫，你能调出原色吗？");
  assert.deepEqual(sources, [origin + group.M06 + "/M06.jpg"]);
  await shotData(p, message.imageUrl, "guide-message", 720, 576);
  await v.bounds();
  await shot("guide-score");
  await tap("收入丹青谱");
  await tap("开始第一题");
  await seen("1 / 35");
  await openPalette(v);
  await seen("月蓝外衫");
  assert.deepEqual(await data(), before);
  const resumed = await p.evaluate(() => window.state.initial);
  const saved = JSON.parse(resumed[key + ".guide"]).saved;
  assert.deepEqual(
    saved.map(({ id, rating }) => [id, rating]),
    [["T00", 99.2]],
  );
  await p.close();
  const again = await run({ initial: resumed, returning: false });
  assert.equal((await runtime(again.p)).images.length, 1);
  await again.p.close();
  const missing = await run({ returning: false, failed: "lesson" });
  await missing.seen("月蓝外衫");
  assert.deepEqual((await runtime(missing.p)).images, [
    group.M06 + "/M06.jpg",
    "T00.jpg",
  ]);
  await missing.p.close();
  console.log(
    "小游戏 · 主包教学、收藏不占正式题、重启和教学图片加载失败回退通过",
  );
}

async function invitations() {
  const v = await run({
    query: { challenge: "M06", mark: "989", friendId: "abc", other: "data" },
    first: "L12",
    returning: false,
  });
  const { p, tap, paint, seen, shot, data, report } = v;
  await seen("月蓝外衫");
  await seen("好友 98.9%");
  assert.deepEqual((await data()).best, {});
  assert.equal((await report()).activity.friend, 1);
  await p.evaluate(() =>
    window.state.events.onShow({ query: window.state.query }),
  );
  await shot("friend-cold");
  assert.equal((await report()).activity.friend, 1);
  await paint(near);
  await tap("给妈妈瞧瞧");
  await seen("打成平手！这回请妈当裁判");
  await tap("接着调");
  await seen("每笔一份，长短都一样");
  await tap("墨");
  await swipe(v);
  await seen("6");
  await tap("给妈妈瞧瞧");
  await seen("99.4%");
  assert.deepEqual((await data()).best.M06.counts, recoveredCounts);
  await seen("比好友高 0.5 分，妈可看见了！");
  await v.bounds();
  await shot("friend-score");
  assert.equal((await data()).saved.length, 0);
  await tap("晒给朋友");
  await seen("给朋友的年签");
  await v.bounds();
  await shot("annual");
  await tap("发给朋友");
  let info = await runtime(p);
  const msg = info.post;
  assert.equal(msg.query, "challenge=M06&mark=994");
  assert(msg.title.includes("99.4%"));
  assert.equal(msg.toCurrentGroup, false);
  assert.deepEqual(Object.keys(msg).sort(), [
    "imageUrl",
    "query",
    "title",
    "toCurrentGroup",
  ]);
  await shotData(p, msg.imageUrl, "message", 720, 576);
  const fromMenu = await p.evaluate(() =>
    window.state.events.onShareAppMessage(),
  );
  assert.equal(fromMenu.query, msg.query);
  assert.equal(fromMenu.title, msg.title);
  const timeline = await p.evaluate(() =>
    window.state.events.onShareTimeline(),
  );
  assert.equal(timeline.query, msg.query);
  await tap("保存年签");
  await seen("年签已存进相册");
  await shotData(p, (await runtime(p)).saved, "poster", 1080, 1590);
  await p.evaluate(() => (window.state.album = "auth deny"));
  await tap("保存年签");
  await seen("可在预览里长按图片保存");
  assert((await runtime(p)).preview);
  await p.evaluate(() => (window.state.album = "cancel"));
  await tap("保存年签");
  await seen("已取消保存");
  await p.evaluate(() => {
    window.state.failExport = true;
  });
  await tap("发给朋友");
  const fallback = (await runtime(p)).post;
  assert.equal(fallback.imageUrl, group.M06 + "/M06.jpg");
  assert.equal(fallback.query, msg.query);
  await tap("返回");
  await tap("收入丹青谱");
  await tap("回原题");
  await seen("2 / 35");
  await openPalette(v);
  await seen("金黄外袍");
  await p.evaluate(() => {
    window.state.events.onHide();
    window.state.events.onShow({ query: window.state.query });
  });
  await seen("金黄外袍");
  assert.equal((await data()).saved.length, 1);
  assert.equal((await report()).activity.answer, 1);
  assert.equal((await report()).activity.friend, 1);
  assert.equal((await report()).activity.invite, 4);
  await tap("丹青谱");
  const choose = async (index, confirm = true) => {
    await p.evaluate(
      ([index, confirm]) => {
        window.state.chooseIndex = index;
        window.state.confirm = confirm;
      },
      [index, confirm],
    );
    await tap("试玩小记");
  };
  await choose(0, false);
  assert.equal((await runtime(p)).clipboard, null);
  await choose(0);
  const code = (await runtime(p)).clipboard;
  assert.match(code, /^DQ2\./);
  assert.deepEqual(decodeReport(code, ids), await report());
  await choose(1);
  await tap("返回");
  await tap("朱砂");
  await v.dip();
  await tap("给妈妈瞧瞧");
  assert.deepEqual(decodeReport(code, ids), await report());
  await tap("丹青谱");
  await choose(1);
  await choose(2, false);
  assert((await report()).activity);
  const game = await data(),
    day = await v.cal();
  await choose(2);
  assert.equal(
    await p.evaluate((k) => window.state.initial[k], logKey),
    undefined,
  );
  assert.deepEqual(await data(), game);
  assert.deepEqual(await v.cal(), day);
  await p.close();
  console.log(
    "小游戏 · 好友冷启动、比分、菜单/主动转发/朋友圈参数、年签导出与相册拒绝降级、小记复制/暂停/清除通过",
  );
}

async function detour() {
  const v = await run({ width: 320, height: 568, dpr: 2 });
  const { p, tap, seen, shot, data, paint, bounds, report } = v;
  await seen("1 / 35");
  await seen("月蓝外衫");
  await bounds();
  const live = await p.evaluate(() => window.state.events.onShareAppMessage());
  assert.equal(live.query, "challenge=M06");
  await shotData(p, live.imageUrl, "before", 720, 576);
  await tap("石青");
  await seen("每笔一份，长短都一样");
  await tap("藤黄");
  const { x, y } = await v.layout();
  await v.dip();
  const afterBrush = await p.evaluate(() =>
    window.state.events.onShareAppMessage(),
  );
  assert.equal(afterBrush.query, live.query);
  assert(
    await p.evaluate(
      ([a, b]) => window.state.files[a] === window.state.files[b],
      [afterBrush.imageUrl, live.imageUrl],
    ),
  );
  await p.evaluate(
    ({ x, y }) => {
      window.touch("Start", x, y, 3);
      window.touch("Start", x, y, 9);
      window.touch("End", x, y, 9);
      window.touch("Move", x + 44, y, 3);
      window.state.events.onHide();
      window.state.events.onShow({ query: {} });
    },
    { x, y },
  );
  await seen("1");
  assert(!(await v.words())["2"]);
  await v.dip();
  await seen("2");
  const incoming = (challenge, mark = "985") =>
    p.evaluate(
      (query) => {
        window.state.events.onHide();
        window.state.events.onShow({ query });
      },
      { challenge, mark },
    );
  await incoming("L12");
  await seen("我来挑战");
  await seen("好友调到了 98.5%");
  assert.equal(
    (await p.evaluate(() => window.state.events.onShareAppMessage())).query,
    "challenge=L12",
  );
  await shot("invite-hot");
  await bounds();
  await tap("返回");
  await seen("2");
  await incoming("M09"); // not in this edition
  await seen("2");
  await incoming("L12", "1000");
  await tap("我来挑战");
  await openPalette(v);
  await seen("金黄外袍");
  await seen("好友 100.0%");
  await tap("胭脂");
  await v.dip();
  await tap("给妈妈瞧瞧");
  await seen("接着调");
  await bounds();
  await tap("回原题");
  await seen("2");
  await seen("月蓝外衫");
  assert(!(await data()).best.M06);
  await tap("下一题");
  await seen("2");
  await v.dip();
  await seen("3");
  await tap("重调");
  await paint(near);
  await tap("给妈妈瞧瞧");
  await tap("接着调");
  await tap("墨");
  await tap("今日一色");
  await seen("来调今日色");
  await shot("daily-small");
  await bounds();
  assert.equal(
    (await p.evaluate(() => window.state.events.onShareAppMessage())).query,
    "challenge=" + (await v.cal()).pick.id,
  );
  await tap("来调今日色");
  await openPalette(v);
  await seen("12月30日");
  await tap("朱砂");
  await v.dip();
  await tap("给妈妈瞧瞧");
  await seen("今日已盖印 · 连续 1 天");
  await tap("回原题");
  await seen("每笔一份，长短都一样");
  await v.dip();
  await seen("6");
  await tap("给妈妈瞧瞧");
  await seen("99.4%");
  assert.equal((await report()).cards.M06.recovered, 1);
  await tap("今日已印");
  await seen("再调一回");
  await p.setViewportSize({ width: 430, height: 920 });
  await p.evaluate(() => window.state.events.onWindowResize());
  await seen("再调一回");
  await bounds();
  await p.evaluate(() => {
    window.state.events.onHide();
    window.now += 86400000;
    window.state.events.onShow({ query: {} });
  });
  await seen("来调今日色");
  await tap("来调今日色");
  await openPalette(v);
  await seen("12月31日");
  await tap("石绿");
  await v.dip();
  await tap("给妈妈瞧瞧");
  await seen("今日已盖印 · 连续 2 天");
  await tap("回原题");
  await seen("99.4%");
  await tap("今日已印");
  await shot("two-days");
  await bounds();
  await tap("12/30");
  await seen("12月30日的年签");
  await seen("发给朋友");
  await tap("发给朋友");
  const past = (await v.cal()).stamps[0];
  assert.equal(
    (await runtime(p)).post.query,
    "challenge=" + past.id + "&mark=" + past.score,
  );
  await tap("返回");
  await seen("再调一回");
  assert.equal((await report()).activity.stamp, 2);
  assert.equal((await report()).activity.friend, 1);
  assert.equal((await report()).activity.answer, 1);
  assert((await report()).returned);
  await p.close();
  console.log(
    "小游戏 · 多指、切后台、热邀请、取消、两笔黄色保持、日印、跨日、尺寸变化、原题补一笔墨通过",
  );
}

async function failures() {
  for (const failed of ["package", "image"]) {
    const v = await run({ failed, blocked: true, noShare: true });
    const { p, tap, seen } = v;
    await tap("画卷没打开，点这里重试");
    await openPalette(v, true);
    await seen("月蓝外衫");
    assert.equal((await runtime(p)).calls.length, failed === "package" ? 2 : 1);
    const images = (await runtime(p)).images;
    assert.equal(images.at(-1), "T00.jpg");
    assert.equal(images.length, failed === "image" ? 3 : 2);
    await tap("石绿");
    await v.dip();
    await tap("给妈妈瞧瞧");
    await tap("晒给朋友");
    await tap("复制同题链接");
    assert.match(
      (await runtime(p)).clipboard,
      /^https:\/\/logic-syd\.github\.io\/drawAnewYear\/\?challenge=M06&mark=\d+$/,
    );
    await tap("返回");
    await tap("接着调");
    await tap("重调");
    if (failed === "package") {
      await tap("朱砂");
      const point = await v.layout();
      await p.evaluate(({ x, y }) => {
        for (let i = 0; i < 100; i++) window.tapAt(x, y);
      }, point);
      await seen("颜料溢出了");
      await tap("重来");
      await seen("先选一种颜料");
      await p.evaluate(() => {
        window.state.failed = "package";
        window.state.events.onShow({ query: { challenge: "L01" } });
      });
      await tap("我来挑战");
      await seen("图像未载入 · 点按重试");
      await tap("回原题");
      await seen("月蓝外衫");
      await p.evaluate(() => {
        window.state.failed = "image";
      });
      await tap("下一题");
      await seen("图像未载入 · 点按重试");
      await tap("图像未载入 · 点按重试");
      await seen("2 / 35");
    }
    await p.close();
  }
  console.log(
    "小游戏 · 分包和图片首次/途中故障、100 笔溢出、存储禁用与旧版分享降级通过",
  );
}
