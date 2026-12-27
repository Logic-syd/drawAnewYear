// Check the evidence file as a local download. No server, API or remote assets.
import { chromium } from "playwright-core";
import { join, resolve } from "node:path";
import { mkdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { read } from "../studio/portrait/cache.mjs";
const dir = resolve(process.argv[2] || "web/framing");
const gate = read(join(dir, "results.json"));
const file = join(dir, "acceptance.html");
const dest = join(dir, "screens");
mkdirSync(dest, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("request", (r) => {
    if (!/^(file|data):/.test(r.url())) errors.push(r.url().slice(0, 100));
  });
  await page.setContent(readFileSync(file, "utf8"));
  assert.equal(
    await page.innerText("#rate"),
    ((100 * gate.combined.count) / gate.combined.total).toFixed(1) + "%",
  );
  assert.equal(await page.locator("#library details").count(), 45);
  assert.equal(await page.locator("#library .piece").count(), 59);
  assert.equal(await page.locator("#library .absent").count(), 2);
  assert.equal(
    await page.locator(".miss").count(),
    gate.combined.failed.length,
  );
  const pictures = await page.evaluate(async () => {
    const srcs = new Set(
      [...document.querySelectorAll(".work")].map(
        (el) => getComputedStyle(el).backgroundImage,
      ),
    );
    for (const src of srcs) {
      const img = new Image();
      img.src = src.slice(5, -2);
      await img.decode();
      if (img.naturalHeight < 1 || img.naturalWidth < 1)
        throw Error("空白图像");
    }
    return srcs.size;
  });
  assert.equal(pictures, 45);
  for (const [width, height] of [
    [1160, 860],
    [768, 920],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await page.click('[for="sample-0"]');
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: join(dest, "overview-" + width + ".jpg"),
      quality: 92,
    });
    const old = await page.locator(".demo-0 .outline").boundingBox();
    assert(old && old.height > 20);
    await page.click('[for="sample-1"]');
    assert.equal(await page.locator(".demonstration:visible").count(), 1);
    const next = await page.locator(".demo-1 .outline").boundingBox();
    assert(next && next.height > old.height);
    assert((await page.innerText(".demo-1")).includes("长裙"));
    for (const [name, n] of [
      ["miss", gate.combined.failed.length],
      [
        "progress",
        gate.after.counts.paintings.count - gate.before.counts.paintings.count,
      ],
      ["small", 5],
      ["multi", 19],
      ["all", 45],
    ]) {
      await page.click('[data-filter="' + name + '"]');
      assert.equal(await page.locator("#library details:visible").count(), n);
    }
    await page.click('[data-filter="small"]');
    await page.click('a[href="#case-L18"]');
    assert(await page.locator("#case-L18[open] .piece").first().isVisible());
    assert.equal(await page.locator("#library details:visible").count(), 45);
    await page
      .locator("#case-L18")
      .screenshot({ path: join(dest, "case-" + width + ".jpg"), quality: 91 });
    const sizes = await page.evaluate(() => {
      document
        .querySelectorAll("#library details")
        .forEach((d) => (d.open = true));
      const views = Array.from(document.querySelectorAll(".work")).filter(
        (el) => el.offsetWidth > 0,
      );
      return [
        document.documentElement.scrollWidth,
        views.length,
        views.every((el) => el.offsetWidth > 0 && el.offsetHeight > 0),
      ];
    });
    assert(sizes[0] <= width + 1, "布局溢出 " + sizes[0]);
    assert.deepEqual(sizes.slice(1), [59 * 3 - 2 + 2, true]);
    await page.evaluate(() =>
      document
        .querySelectorAll("#library details")
        .forEach((d) => (d.open = false)),
    );
  }
  assert.deepEqual(errors, []);
  assert(!readFileSync(file, "utf8").includes("offline-check-without-secrets"));
  console.log(
    "单页报告通过 4 种宽度、45 幅原画、59 件参照、题面切换和失败项跳转检查",
  );
} finally {
  await browser.close();
}
