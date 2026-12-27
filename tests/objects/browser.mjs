// Exercise actual files, ZIP, held results, separate actions and offline downloads.
// Vision is a fixed fixture here. No keys or private paintings are required.
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { zipSync } from "fflate";
import { chromium } from "playwright-core";
import { server } from "../../studio/objects/service.mjs";

const calls = [];
const ask = async (stage, jpeg) => {
  calls.push(stage);
  assert.equal(jpeg[0], 255);
  if (stage === "detail")
    return {
      spent: 0,
      result: {
        note: "实面测试",
        items: [
          {
            kind: "桌案",
            name: "左侧方桌",
            face: "桌面",
            tone: "绿色",
            box: [50, 50, 950, 950],
            parts: [[100, 100, 900, 100, 900, 600, 100, 600]],
            holes: [[400, 200, 600, 200, 600, 400, 400, 400]],
            pins: [
              [200, 300],
              [820, 300],
            ],
          },
          {
            kind: "坐具",
            name: "细腿小凳",
            face: "凳沿",
            tone: "绿色",
            box: [100, 100, 900, 900],
            parts: [[100, 100, 900, 100, 900, 106, 100, 106]],
            holes: [],
            pins: [
              [200, 103],
              [800, 103],
            ],
          },
        ],
      },
    };
  return {
    spent: 0,
    result: {
      kind: "桌案",
      name: "左侧方桌",
      identity: 2,
      size: 3,
      tone: 2,
      clear: 2,
      reason: "桌腿与桌面相接",
    },
  };
};
const app = await server({ ask });
app.listen(0, "127.0.0.1");
await once(app, "listening");
const url = "http://127.0.0.1:" + app.address().port;
const path =
  process.env.CHROME ||
  ["/usr/bin/chromium", "/usr/bin/google-chrome"].find(existsSync);
let browser;
try {
  const blocked = await fetch(url + "/api/detail", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", Origin: "https://example.com" },
    body: "test",
  });
  assert.equal(blocked.status, 403);
  const bad = await fetch(url + "/api/screen", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", Origin: url },
    body: "test",
  });
  assert.equal(bad.status, 400);
  assert.equal((await fetch(url + "/segment")).status, 403);
  assert.deepEqual(calls, []);
  browser = await chromium.launch({ executablePath: path });
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  const png = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 1537;
      c.height = 857;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#286D42";
      ctx.fillRect(0, 0, c.width, c.height);
      return c.toDataURL().split(",")[1];
    }),
    "base64",
  );
  const buffer = Buffer.from(
    zipSync({
      "图/<script>无名.png": png,
      "copy.png": png,
      "__MACOSX/xxx.png": png,
      "readme.md": new Uint8Array(),
    }),
  );
  await page.setInputFiles("#files", {
    name: "画.zip",
    mimeType: "application/zip",
    buffer,
  });
  await page.click("#start");
  await page.waitForSelector("#measure:enabled");
  assert.deepEqual(calls, ["screen", "structure"]);
  assert.match(await page.locator("article h2").textContent(), /<script>无名/);
  assert.equal(await page.locator("article script").count(), 0);
  assert.equal(await page.locator(".other li").count(), 1);
  await page.click("#measure");
  await page.waitForSelector(".swatch code");
  assert.deepEqual(calls, ["screen", "structure", "detail"]);
  async function save(button) {
    const waiting = page.waitForEvent("download");
    await page.click("#" + button);
    return (await waiting).path();
  }
  const json = JSON.parse(readFileSync(await save("json")));
  assert.equal(json.selected.length, 1);
  assert.equal(json.rows[1].duplicate, true);
  const detail = json.rows[0].detail;
  assert.equal(detail.results[0].point.hex, "#286D42");
  assert.equal(detail.results[1].decision, "hold");
  assert.equal(detail.width, 1537);
  assert.equal(detail.analysisSize[0], 960);
  assert.equal(detail.photo, undefined);
  assert.equal(detail.results[0].overlay, undefined);
  const file = await save("html");
  assert.doesNotMatch(
    readFileSync(file, "utf8"),
    /<script[ >]|DANQING_API_KEY|127\.0\.0\.1/,
  );
  await page.context().setOffline(true);
  await page.goto("about:blank");
  await page.setContent(readFileSync(file, "utf8"));
  assert.equal(await page.locator(".swatch code").textContent(), "#286D42");
  const picture = page.locator("article .photo").first();
  await picture.click();
  assert.equal(
    await picture
      .locator(".shade")
      .evaluate((e) => getComputedStyle(e).opacity),
    "1",
  );
  for (const width of [320, 375, 1100]) {
    await page.setViewportSize({ width, height: 820 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    "物品工坊 · 离线浏览器、ZIP 去重、阶段隔离、源像素、遮罩和两种导出通过",
  );
} finally {
  await browser?.close();
  app.closeAllConnections();
  app.close();
}
