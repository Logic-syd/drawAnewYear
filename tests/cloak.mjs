import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const trial = process.argv.includes("--strokes");
const dir = trial ? "web/cloak-strokes" : "web/cloak";
const cases = trial
  ? JSON.parse(readFileSync("tests/stroke-candidates.json", "utf8")).slice(
      0,
      10,
    )
  : JSON.parse(readFileSync("tests/mama-recipes.json", "utf8"));
const average = trial ? "99.2%" : "99.4%";
const byName = new Map(cases.map((entry) => [entry.name, entry]));
const score = (entry) => entry.score.toFixed(1) + "%";
const brush = (i) => [63 + (i % 4) * 87, i < 4 ? 630 : 717];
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
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  const url = "http://localhost:7123/";
  await page.route(url + "**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body:
        r.request().url() === url
          ? readFileSync(dir + "/index.html")
          : "<canvas></canvas>",
    }),
  );
  await page.addInitScript(() => {
    window.words = [];
    const transform = CanvasRenderingContext2D.prototype.setTransform;
    CanvasRenderingContext2D.prototype.setTransform = function (...args) {
      window.words.length = 0;
      return transform.call(this, ...args);
    };
    const old = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...args) {
      window.words.push(t);
      return old.call(this, t, ...args);
    };
  });
  const words = () => page.evaluate(() => window.words);
  const seen = async (word) => {
    try {
      await page.waitForFunction((w) => window.words.includes(w), word, {
        timeout: 3500,
      });
    } catch {
      assert.fail("Missing " + word + " in " + JSON.stringify(await words()));
    }
  };
  const shot = async (n) => {
    await page.waitForTimeout(410);
    await page.screenshot({
      path: (trial ? "/tmp/cloak-strokes-" : "/tmp/cloak-") + n + ".png",
    });
  };
  const tap = (x, y) => page.touchscreen.tap(x, y);

  // The UI chooses the work. Look up its recipe without predicting the draw.
  async function question(submitted, collected) {
    await seen("给妈妈瞧瞧");
    await seen(
      collected === undefined
        ? `${submitted.length + 1} / ${cases.length}`
        : `已藏 ${collected}`,
    );
    const labels = (await words()).filter((w) => byName.has(w));
    assert.equal(labels.length, 1, JSON.stringify(labels));
    const entry = byName.get(labels[0]);
    assert(
      !submitted.includes(entry),
      "Repeated work in a batch: " + entry.name,
    );
    await seen("待染的" + entry.name.slice(2));
    return entry;
  }
  async function board(
    submitted,
    {
      complete = false,
      summary = `平均契合度 ${average}　·　10 件完全契合`,
    } = {},
  ) {
    await seen(summary);
    await seen(complete ? "新衣齐了，过年啦！" : "妈妈的新衣");
    assert.equal((await words()).includes("继续染衣"), !complete);
    const cells = (await words()).filter(
      (w) => byName.has(w) || /^\d+\.\d%$/.test(w),
    );
    assert.deepEqual(
      cells,
      submitted.flatMap((e) => [e.name, score(e)]),
    );
  }

  // Every previously submitted work can be skipped without painting it again.
  async function skipPractice(press, pending) {
    const batch = [];
    for (const [i] of pending.entries()) {
      const entry = await question(batch, cases.length - pending.length);
      assert(
        pending.includes(entry),
        "Collected work drawn again: " + entry.name,
      );
      batch.push(entry);
      await seen(i === pending.length - 1 ? "看成绩单" : "下一题");
      await press(327, 800);
    }
  }

  // Test the submission lock independently of the already completed profile.
  async function mixingControls(press, key) {
    const submitted = [],
      marks = [];
    const best = () =>
      page.evaluate((key) => JSON.parse(localStorage.getItem(key)).best, key);
    for (let i = 0; i < cases.length; i++) {
      const entry = await question(submitted);
      const next = i === cases.length - 1 ? "看成绩单" : "下一题";
      await seen("重调");
      await seen(next);
      if (!i || i === cases.length - 1) {
        const blocked = async () => {
          await press(327, 800);
          assert.equal(await question(submitted), entry);
          assert.equal((await best())[entry.id], undefined);
        };
        await blocked();
        await press(...brush(1));
        await blocked();
        await press(164, 454); // Outside the dish
        await blocked();
        await press(260, 510);
        await seen("我的" + entry.name.slice(2));
        await press(60, 800);
        await seen("先选一种颜料");
        await blocked();
      }

      // An actual stroke is still a draft. The blocked button must preserve it.
      await press(...brush(0));
      await press(260, 510);
      await press(327, 800);
      await seen("给妈妈瞧瞧");
      await seen(entry.name);
      await seen("我的" + entry.name.slice(2));
      assert.equal((await best())[entry.id], undefined);
      await press(195, 800);
      await seen("契合度达到 99%，就能收入丹青谱");
      const result = (await best())[entry.id];
      assert.equal(result.color, "#C42718");
      assert(result.rating < 98);
      marks.push({ name: entry.name, score: result.rating });
      if ([1, 2, 3].includes(i)) {
        await press(85, 800);
        assert.equal(await question(submitted), entry);
        // Continue blank, after a reset, and with an unsubmitted better draft.
        if (i !== 1) {
          for (const pigment of i === 2 ? [1] : entry.taps) {
            await press(...brush(pigment));
            await press(260, 510);
          }
          await seen("我的" + entry.name.slice(2));
          if (i === 2) {
            await press(60, 800);
            assert.equal(await question(submitted), entry);
          }
        }
      }
      submitted.push(entry);
      await seen(next);
      await press(327, 800);
      assert.deepEqual((await best())[entry.id], result);
    }
    const average =
      Math.round(
        marks.reduce((sum, e) => sum + Math.round(10 * e.score), 0) /
          marks.length,
      ) / 10;
    const summary = `平均契合度 ${average.toFixed(1)}%　·　0 件完全契合`;
    await board(marks, { summary });
    await press(275, 735);
    await skipPractice(press, submitted);
    await board(marks, { summary });
  }
  async function retryAndSpill(entry, previous) {
    await tap(85, 800);
    await seen(entry.name);
    await seen("给妈妈瞧瞧");
    await page.mouse.move(60, 625);
    await page.mouse.down();
    await page.mouse.move(264, 511, { steps: 10 });
    await page.mouse.move(340, 535, { steps: 7 });
    await page.mouse.up();
    await seen("我的" + entry.name.slice(2));
    await tap(164, 454); // Outside the dish must not undo the stroke.
    await tap(195, 800);
    await seen("契合度达到 99%，就能收入丹青谱");
    await seen(`${previous.length + 1} / ${cases.length}`);
    const mine = await page.evaluate(() =>
      Array.from(
        document
          .querySelector("canvas")
          .getContext("2d")
          .getImageData(280, 695, 1, 1).data,
      ),
    );
    assert.deepEqual(mine, [196, 39, 24, 255]); // 朱砂 in the result swatch
    await shot("low");
    await tap(85, 800);
    await tap(60, 623);
    await page.evaluate(() => {
      const c = document.querySelector("canvas");
      c.setPointerCapture = () => {};
      try {
        for (let i = 0; i < 100; i++) {
          const opts = { clientX: 257, clientY: 509, pointerId: 1, button: 0 };
          c.dispatchEvent(new PointerEvent("pointerdown", opts));
          c.dispatchEvent(new PointerEvent("pointerup", opts));
        }
      } finally {
        delete c.setPointerCapture;
      }
    });
    await seen("颜料溢出了");
    await tap(195, 478);
    await seen("先选一种颜料");
    assert.equal(await question(previous), entry);
    await page.setViewportSize({ width: 1150, height: 760 });
    await shot("wide");
    await page.setViewportSize({ width: 390, height: 844 });
    await seen(entry.name);
  }

  const images = Object.fromEntries(
    cases.map(({ id }) => {
      const file = "art/" + id + ".jpg";
      return [
        file,
        "data:image/jpeg;base64," +
          readFileSync(dir + "/minigame/" + file).toString("base64"),
      ];
    }),
  );
  // Start in a fresh document each time. wx storage survives cold launches,
  // but callbacks, images and the touch pointer must all be recreated.
  async function openWechat() {
    await page.goto(url + "wx");
    await page.evaluate((images) => {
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
            set(file) {
              window.loaded = file;
              im.setAttribute("src", images[file]);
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
        getStorageSync(key) {
          return localStorage.getItem("wx:" + key) || "";
        },
        setStorageSync(key, value) {
          localStorage.setItem("wx:" + key, value);
        },
      };
    }, images);
    await page.addScriptTag({ path: dir + "/minigame/game.js" });
    await page.waitForFunction(() => window.touch != null, null, {
      timeout: 3500,
    });
  }
  const wxTap = (x, y) =>
    page.evaluate(
      ([clientX, clientY]) => {
        const e = { changedTouches: [{ identifier: 1, clientX, clientY }] };
        window.touch(e);
        window.end(e);
      },
      [x, y],
    );
  async function dragFirstPigment(index) {
    const pixels = () =>
      page.evaluate(() => document.querySelector("canvas").toDataURL());
    const start = await pixels();
    await page.evaluate(([clientX, clientY]) => {
      window.touch({ changedTouches: [{ identifier: 1, clientX, clientY }] });
    }, brush(index));
    const dipped = await pixels();
    assert.ok(start !== dipped);
    await page.evaluate(() => {
      for (const x of [216, 249, 280])
        window.move({
          changedTouches: [{ identifier: 1, clientX: x, clientY: 525 }],
        });
      window.end({ changedTouches: [{ identifier: 1 }] });
    });
    assert.ok(dipped !== (await pixels()));
  }

  async function matchRecipe(press, entry, drag = false, capture = false) {
    for (const [j, pigment] of entry.taps.entries()) {
      if (drag && !j) await dragFirstPigment(pigment);
      else {
        await press(...brush(pigment));
        await press(260, 510);
      }
    }
    await seen("我的" + entry.name.slice(2));
    if (capture) await shot("dyed");
    await press(195, 800);
    await seen("完全契合");
    await seen(score(entry));
    await seen(entry.name);
  }
  async function collect(press) {
    await seen("收入丹青谱");
    await press(195, 742);
    await seen("已收入丹青谱");
    assert(!(await words()).includes("再试一次"));
  }

  async function playRound(wechat) {
    const press = wechat ? wxTap : tap;
    const reopen = wechat ? openWechat : () => page.reload();
    const submitted = [];
    for (let i = 0; i < cases.length; i++) {
      let entry = await question(submitted);
      // Reload twice before playing, once mid-round, and at the sole remaining work.
      const reloads = i === 0 ? 2 : i === 4 || i === cases.length - 1 ? 1 : 0;
      for (let n = 0; n < reloads; n++) {
        const before = entry;
        await reopen();
        entry = await question(submitted);
        if (cases.length - i > 1) assert.notEqual(entry, before);
        else assert.equal(entry, before);
      }
      if (wechat)
        assert.equal(
          await page.evaluate(() => window.loaded),
          "art/" + entry.id + ".jpg",
        );
      if (!i && !wechat) await shot("start");

      await matchRecipe(press, entry, wechat && !i, !wechat && !i);
      await seen(i === cases.length - 1 ? "看成绩单" : "下一题");
      submitted.push(entry);
      if (!wechat) await shot(entry.id);
      // Keep two high-scoring works out of the collection for replay.
      if (i !== 1 && i !== 3) await collect(press);

      if (!i) {
        if (!wechat) {
          await shot("done");
          const credit = (await words()).find(
            (w) => w.endsWith(" · " + entry.name) && w.startsWith("《"),
          );
          assert(credit);
          await tap(80, 240);
          await seen(credit.split(" · ")[0] + "原图　点按返回");
          await tap(80, 240);
        }
        await press(85, 800);
        await seen("华夏丹青谱");
        await press(334, 216);
        await seen("已收入丹青谱");
        await reopen();
        await question(submitted);
        await press(337, 420);
        await seen("已点亮 1 幅");
        assert((await words()).some((w) => w.endsWith(" · " + entry.name)));
        await press(334, 216);
      } else if (!wechat && i === 1) {
        await retryAndSpill(entry, submitted.slice(0, i));
        await press(327, 800);
      } else if (i === 2) await reopen();
      else await press(280, 800);
    }

    await board(submitted);
    const pending = [submitted[1], submitted[3]];
    await reopen();
    await skipPractice(press, pending);
    await board(submitted);

    // Both uncollected successes remain playable until explicitly saved.
    await press(275, 735);
    const replay = await question([], 8);
    assert(pending.includes(replay));
    await matchRecipe(press, replay);
    await collect(press);
    await seen("下一题");
    await press(280, 800);
    const last = pending.filter((entry) => entry !== replay);
    await skipPractice(press, last);
    await board(submitted);
    await reopen();
    await skipPractice(press, last);
    await board(submitted);

    // The final unsigned work can also be saved from its original board cell.
    const slot = submitted.indexOf(last[0]);
    await press(280, 280 + Math.floor(slot / 2) * 85);
    await seen(last[0].name);
    await seen(score(last[0]));
    await collect(press);
    await press(280, 800);
    await board(submitted, { complete: true });
    if (!wechat) await shot("finish");
    await reopen();
    await board(submitted, { complete: true });
    await press(195, 735);
    await seen("已点亮 10 幅");
    await seen("1 / 2");
    if (!wechat) await shot("book");
    await press(298, 655);
    await seen("2 / 2");
    assert((await words()).some((w) => w.endsWith(" · " + submitted[0].name)));
    await press(334, 216);
    await board(submitted, { complete: true });
    await press(275, 615);
    await seen(submitted.at(-1).name);
    await seen(score(submitted.at(-1)));
    await seen("已收入丹青谱");
    await press(280, 800);
    await board(submitted, { complete: true });

    const key =
      (wechat ? "wx:" : "") +
      (trial ? "nian.cloak.brush-window.v1" : "nian.cloak.v1");
    await page.evaluate((k) => localStorage.removeItem(k), key);
    await reopen();
    await mixingControls(press, key);
    assert.deepEqual(errors, []);
    console.log(
      wechat ? "WeChat" : "Web",
      "touch, scores, reloads, board, collection and submission controls passed:",
      submitted.map((s) => s.id).join(" → "),
    );
  }
  await page.goto(url);
  await playRound(false);
  await openWechat();
  await playRound(true);
} finally {
  await browser.close();
}
