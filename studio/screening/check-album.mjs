// Check the user-facing catalogue inside a real "导出推荐题" archive.
// Every HTTP request is fulfilled directly from the ZIP. No external
// service, API key, or filesystem path is available to the page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { unzipSync, strFromU8 } from "fflate";
import { root, write } from "../selection/capture.mjs";
import { read, fingerprint } from "../portrait/cache.mjs";
import { pigments } from "../../src/core.ts";
const dir = join(root, "web/screening/ten");
const zip = readFileSync(join(dir, "run10-ready.zip"));
const metadata = read(join(dir, "run10.json"));
assert.equal(metadata.readyZip, fingerprint(zip));
assert.equal(
  metadata.pageHash,
  fingerprint(readFileSync(join(root, "web/丹青工坊.html"))),
);
assert(metadata.portable);
const content = unzipSync(zip);
const palette = JSON.parse(strFromU8(content["palette.json"]));
assert.equal(palette.length, 8);
const base = "http://127.0.0.1:4187";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const widths = [320, 390, 768, 1180];
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  const errors = [];
  page.setDefaultTimeout(180000);
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const key = decodeURIComponent(url.pathname.slice(1));
    if (
      url.origin !== base ||
      !Object.hasOwn(content, key) ||
      !/\.(png|html)$/.test(key)
    ) {
      errors.push(key);
      return route.abort();
    }
    return route.fulfill({
      body: Buffer.from(content[key]),
      contentType: key.endsWith(".html")
        ? "text/html;charset=utf-8"
        : "image/png",
    });
  });
  await page.goto(base + "/题目一览.html");
  const list = page.locator("article");
  assert.equal(await list.count(), palette.length);
  const valid = await page.evaluate(() =>
    [...document.images].every((i) => i.naturalWidth && i.complete),
  );
  assert(valid);
  for (const [i, p] of palette.entries()) {
    const row = list.nth(i);
    assert.equal(await row.locator("img").getAttribute("src"), p.frame.file);
    assert.equal(await row.locator(".ask").textContent(), p.frame.prompt);
    assert((await row.locator(".key").textContent()).includes(p.color));
    assert(
      (await row.locator(".key").textContent()).includes(
        p.recipe.length + " 笔",
      ),
    );
    const point = await row
      .locator("svg circle")
      .evaluateAll((nodes) =>
        nodes.map((t) => [t.cx.baseVal.value, t.cy.baseVal.value]),
      );
    const center = p.frame.localSample.map((v) => v + 0.5);
    assert.deepEqual(point, [center, center]);
    await row.locator("summary").click();
    const text = await row.locator("details").innerText();
    assert(text.includes(p.score + "%"));
    const counts = pigments.map(
      (name) => p.recipe.filter((t) => name === t).length,
    );
    assert.equal(
      counts.reduce((x, y) => x + y),
      p.recipe.length,
    );
    for (const [j, n] of counts.entries())
      if (n) assert(text.includes(pigments[j] + " × " + n));
  }
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    const sizes = await page.evaluate(() => ({
      screen: document.documentElement.scrollWidth,
      overflow: [
        ...document.querySelectorAll("article,.answer,details,.ask,p"),
      ].filter((t) => t.scrollWidth > t.clientWidth + 1).length,
      aligned: [...document.querySelectorAll("article")].every((t) => {
        const a = t.querySelector("img").getBoundingClientRect();
        const b = t.querySelector("svg").getBoundingClientRect();
        return (
          a.height > 0 &&
          a.width > 0 &&
          ["x", "y", "width", "height"].every((k) => Math.abs(a[k] - b[k]) <= 1)
        );
      }),
    }));
    assert(
      sizes.screen <= width + 1 && sizes.aligned && !sizes.overflow,
      JSON.stringify({ width, ...sizes }),
    );
    if (width === 390 || width === 1180)
      await page.screenshot({
        path: join(dir, "album-" + width + ".jpg"),
        fullPage: true,
        quality: 90,
      });
    for (const [toggle, circles, answers] of [
      ["plain", 0, 8],
      ["hide", 0, 0],
      ["plain", 8, 0],
      ["hide", 8, 8],
    ]) {
      await page.locator("label[for=" + toggle + "]").click();
      assert.equal(await page.locator("article svg:visible").count(), circles);
      assert.equal(
        await page.locator("article .answer:visible").count(),
        answers,
      );
    }
    console.log(width, "像素，题面、圈心、答案开关和配方均已核对");
  }
  assert.deepEqual(errors, []);
  write(join(dir, "album.json"), {
    zip: metadata.readyZip,
    widths,
    questions: palette.length,
  });
} finally {
  await browser.close();
}
