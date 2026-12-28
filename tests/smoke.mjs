import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const failures = [];
  page.on("pageerror", (err) => failures.push(err.message));
  await page.evaluate(() => {
    const p = CanvasRenderingContext2D.prototype,
      original = p.fillText,
      reset = p.setTransform;
    window.labels = [];
    p.setTransform = function (...a) {
      if (this.canvas.isConnected) window.labels = [];
      return reset.apply(this, a);
    };
    p.fillText = function (s, x, y, ...args) {
      if (this.canvas.isConnected) {
        const point = this.getTransform().transformPoint({ x, y });
        window.labels.push({ s, x: point.x, y: point.y });
      }
      return original.call(this, s, x, y, ...args);
    };
  });
  await page.setContent(readFileSync("web/画个中国年.html", "utf8"));
  const labels = () => page.evaluate(() => window.labels);
  const wait = async (s) =>
    page.waitForFunction((t) => window.labels.some((l) => l.s === t), s, {
      timeout: 3500,
    });
  const tap = async (s) => {
    const pos = (await labels()).find((l) => l.s === s);
    assert(pos, "Missing " + s);
    await page.touchscreen.tap(pos.x, pos.y);
  };
  const pixels = () =>
    page.evaluate(() => document.querySelector("canvas").toDataURL());
  const wardrobe = "妈妈的新衣";
  const furniture = "给家里添置新家具";
  const dinner = "吃年夜饭啦";
  async function pickTheme(name, part) {
    await wait("过年啦，先忙哪件事？");
    for (const title of [wardrobe, furniture, dinner]) await wait(title);
    await tap(name);
    await wait(part);
    await wait("朱砂");
  }
  await pickTheme(wardrobe, "外衣");
  const start = await pixels();
  await tap("落款");
  assert.ok(start === (await pixels()));
  assert(!(await labels()).some((v) => /^[123] 色$/.test(v.s)));
  async function points() {
    const data = await labels();
    const left = data.find((t) => t.s === "朱砂");
    const right = data.find((t) => t.s === "石青");
    const k = (right.x - left.x) / 262.5;
    return [
      [-46, 8],
      [6, -13],
      [-24, 19],
      [38, 6],
      [66, -5],
    ].map(([x, y]) => [left.x + k * (197 + x), left.y + k * (y - 156)]);
  }
  async function stroke() {
    const pts = await points();
    await page.mouse.move(...pts[0]);
    await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(...p, { steps: 3 });
    await page.mouse.up();
  }
  await page.screenshot({ path: "/tmp/start.png" });
  await tap("藤黄");
  const [inside] = await points();
  for (let i = 0; i < 2; i++) await page.touchscreen.tap(...inside);
  await tap("石青");
  for (let i = 0; i < 7; i++) await page.touchscreen.tap(...inside);
  assert(!(await labels()).some((v) => /^\d+$/.test(v.s)));
  await page.waitForTimeout(600);
  const nine = await pixels();
  await tap("目标色");
  assert.ok(nine === (await pixels()));
  // Group the repetitive setup strokes, keeping real touches for the boundaries.
  async function fillDish(count) {
    await page.evaluate(
      ({ count, inside: [clientX, clientY] }) => {
        const canvas = document.querySelector("canvas");
        canvas.setPointerCapture = () => {};
        try {
          for (let i = 0; i < count; i++) {
            const input = { clientX, clientY, pointerId: 1, button: 0 };
            canvas.dispatchEvent(new PointerEvent("pointerdown", input));
            canvas.dispatchEvent(new PointerEvent("pointerup", input));
          }
        } finally {
          delete canvas.setPointerCapture;
        }
      },
      { count, inside },
    );
  }
  await fillDish(90);
  assert(!(await labels()).some((v) => v.s === "颜料溢出了"));
  await page.touchscreen.tap(...inside);
  await wait("颜料溢出了");
  await page.screenshot({ path: "/tmp/spill.png" });
  await tap("落款");
  await wait("颜料溢出了");
  await tap("重来");
  assert.ok(start === (await pixels()));
  await tap("石青");
  await page.touchscreen.tap(...inside);
  await tap("落款");
  await tap("再试一次");
  await tap("朱砂");
  await wait("在碟里涂一涂");
  await tap("落款");
  await wait("在碟里涂一涂");
  await stroke();
  const one = await pixels();
  await tap("石青");
  await stroke();
  assert.ok(one !== (await pixels()));
  assert(!(await labels()).some((v) => v.s === "撤销" || v.s === "重调"));
  await tap("落款");
  await wait("原色契合度");
  assert((await labels()).some((v) => v.s.includes("北京故宫")));
  assert(!(await labels()).some((v) => v.s === "收入丹青谱"));
  await page.screenshot({ path: "/tmp/result.png" });
  await tap("再试一次");
  await tap("石青");
  for (let i = 0; i < 5; i++) await stroke();
  await tap("墨");
  await stroke();
  await tap("落款");
  await wait("收入丹青谱");
  await page.screenshot({ path: "/tmp/unlock.png" });
  await tap("收入丹青谱");
  await tap("丹青谱");
  assert((await labels()).some((v) => v.s === "已点亮 1 幅"));
  await page.screenshot({ path: "/tmp/book.png" });
  await tap("返回");
  await tap("下一题");
  await wait("宫女衣");
  async function submitRed() {
    await tap("朱砂");
    await stroke();
    await tap("落款");
    await wait("原色契合度");
  }
  await submitRed();
  await tap("下一题");
  await wait("裙摆");
  await submitRed();
  await tap("换主题");
  await pickTheme(furniture, "妆匣");
  {
    await tap("朱砂");
    await fillDish(30);
    // Use a contrasting pigment so even one dose changes the rounded RGB.
    await tap("石青");
    const readDish = () =>
      page.evaluate(
        ([x, y]) =>
          Array.from(
            document
              .querySelector("canvas")
              .getContext("2d")
              .getImageData(x, y, 1, 1).data,
          ),
        inside,
      );
    const red = await readDish();
    await stroke();
    await page.waitForTimeout(650);
    // One swipe must not flush a full dish. Repeated swipes still build up.
    const firstPass = await readDish();
    assert.notDeepEqual(firstPass, red);
    assert(firstPass[1] < red[1] + 10);
    for (let j = 0; j < 4; j++) await stroke();
    await page.waitForTimeout(650);
    const afterFive = await readDish();
    console.log("妆匣", red, afterFive);
    assert(afterFive[1] > red[1] + 10);
    await tap("落款");
    const sample = (await labels()).find((l) => l.s === "我的颜色");
    const scored = await page.evaluate(
      ({ x, y }) =>
        Array.from(
          document
            .querySelector("canvas")
            .getContext("2d")
            .getImageData(x, y + 30, 1, 1).data,
        ),
      sample,
    );
    assert.deepEqual(scored, afterFive);
  }
  await tap("换主题");
  await pickTheme(wardrobe, "骑装");
  await submitRed();
  await tap("下一题");
  await wait("外衣");

  assert.ok(start === (await pixels()));
  await page.touchscreen.tap(200, 150);
  assert.ok((await labels()).some((v) => v.s.includes("原图")));
  await page.touchscreen.tap(200, 150);
  assert.ok(start === (await pixels()));
  const session = await page.context().newCDPSession(page);
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 844],
    [1150, 760],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(
      (w) => document.querySelector("canvas").width === w,
      width,
    );
    assert(
      (await labels()).every(
        (v) => v.x > 0 && v.x < width && v.y > 0 && v.y < height,
      ),
    );
    const first = await pixels();
    const { x, y } = (await labels()).find((v) => v.s === "藤黄");
    const touch = (type, p) =>
      session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: p ? [{ x: p[0], y: p[1] }] : [],
      });
    await touch("touchStart", [x, y]);
    for (const p of await points()) await touch("touchMove", p);
    await touch("touchEnd");
    await tap("朱砂");
    const diff = () =>
      page.evaluate(() => {
        const c = document.querySelector("canvas");
        const data = c
          .getContext("2d")
          .getImageData(0, 0, c.width, c.height).data;
        if (!window.yellow) {
          window.yellow = data;
          return 0;
        }
        let changes = 0;
        for (let i = 0; i < data.length; i++)
          if (window.yellow[i] !== data[i]) changes++;
        return changes;
      });
    await page.evaluate(() => (window.yellow = null));
    await diff();
    const pts = await points();
    const sample = () =>
      page.evaluate(
        ([x, y]) =>
          Array.from(
            document
              .querySelector("canvas")
              .getContext("2d")
              .getImageData(x, y, 1, 1).data,
          ),
        pts[0],
      );
    const yellow = await sample();
    assert.deepEqual(yellow, [245, 188, 50, 255]);
    await touch("touchStart", pts[0]);
    await touch("touchMove", pts[1]);
    await touch("touchCancel");
    await page.waitForTimeout(100);
    assert.deepEqual(await sample(), yellow);
    // Allow isolated edge rasterization differences on full-canvas redraw.
    assert.ok((await diff()) < 100);
    await stroke();
    await page.waitForTimeout(600);
    assert.notDeepEqual(await sample(), yellow);
    assert.ok((await diff()) > 100);
    if (width === 1150) await page.screenshot({ path: "/tmp/large.png" });
    if (width === 390) await page.screenshot({ path: "/tmp/paint.png" });
    await tap("落款");
    await wait("原色契合度");
    assert.equal((await labels()).filter((v) => v.s.endsWith("%")).length, 1);
    await tap("再试一次");
    assert.ok(first === (await pixels()));
    await tap("墨");
    await stroke();
    await tap("落款");
    await tap("下一题");
    await wait("蘸取颜料，来回涂抹");
    assert.ok(first !== (await pixels()));
    console.log("passed", width, height);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () => document.querySelector("canvas").width === 390,
  );
  await tap("石青");
  await stroke();
  await page.waitForTimeout(600);
  await tap("落款");
  await wait("原色契合度");
  const before = await pixels();
  await tap("换主题");
  await wait("过年啦，先忙哪件事？");
  await page.screenshot({ path: "/tmp/selection.png" });
  await tap("返回");
  assert.ok(before === (await pixels()));
  for (const [theme, part, nextPart] of [
    [furniture, "椅背", "屏风"],
    [dinner, "果盘", "酒具"],
    [wardrobe, "宫女衣", "裙摆"],
  ]) {
    await tap("换主题");
    await pickTheme(theme, part);
    await page.screenshot({ path: "/tmp/" + part + ".png" });
    await submitRed();
    await tap("下一题");
    await wait(nextPart);
    await wait("蘸取颜料，来回涂抹");
    await submitRed();
  }
  console.log("Picker passed");
  // Exercise the compiled WeChat entry with a browser-backed Canvas and touch shim.
  await page.setContent("<canvas></canvas>");
  await page.evaluate(
    (src) => {
      let first = true;
      window.wx = {
        createCanvas() {
          if (first) {
            first = false;
            return document.querySelector("canvas");
          }
          return document.createElement("canvas");
        },
        getWindowInfo: () => ({
          windowWidth: 390,
          windowHeight: 844,
          pixelRatio: 2,
        }),
        getMenuButtonBoundingClientRect: () => ({ bottom: 48 }),
        createImage() {
          const im = new Image();
          Object.defineProperty(im, "src", {
            set() {
              im.setAttribute("src", src);
            },
          });
          return im;
        },
        onShow() {},
        onTouchMove(fn) {
          window.move = fn;
        },
        onTouchEnd(fn) {
          window.end = fn;
        },
        onTouchCancel() {},
        onTouchStart(fn) {
          window.touch = fn;
        },
        getStorageSync() {
          return "";
        },
        setStorageSync() {},
      };
    },
    "data:image/jpeg;base64," +
      readFileSync("minigame/mirror.jpg").toString("base64"),
  );
  await page.addScriptTag({ path: "minigame/game.js" });
  await page.waitForFunction(() => window.touch != null, null, {
    timeout: 3500,
  });
  // WeChat draws its 792-pixel board below the 52-pixel system header.
  await page.evaluate(() => {
    window.touch({
      changedTouches: [{ identifier: 1, clientX: 250, clientY: 315 }],
    });
    window.end({ changedTouches: [{ identifier: 1 }] });
  });
  const wxStart = await pixels();
  await page.evaluate(() =>
    window.touch({
      changedTouches: [{ identifier: 1, clientX: 65, clientY: 645 }],
    }),
  );
  const dipped = await pixels();
  assert.ok(wxStart !== dipped);
  await page.evaluate(() => {
    for (const x of [216, 249, 280])
      window.move({
        changedTouches: [{ identifier: 1, clientX: x, clientY: 525 }],
      });
    window.end({ changedTouches: [{ identifier: 1 }] });
  });
  assert.ok(dipped !== (await pixels()));
  assert.deepEqual(failures, []);
  console.log("WeChat entry passed with mock APIs");
} finally {
  await browser.close();
}
