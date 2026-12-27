// Validate the exact downloadable offline report at small and wide sizes.
import { chromium } from "playwright-core";
import { join, resolve } from "node:path";
import { mkdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { read } from "../studio/portrait/cache.mjs";
const dir = resolve("web/selection");
const proof = process.argv.includes("--proof");
const gate = read(join(dir, proof ? "core-check.json" : "acceptance.json"));
const file =
  process.env.SELECTION_REPORT_PATH ||
  join(dir, proof ? "proof.html" : "acceptance.html");
const dest = join(dir, proof ? "proof-screens" : "screens");
const html = readFileSync(file, "utf8");
mkdirSync(dest, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage(),
    errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("request", (r) => {
    if (!/^(?:file|data):/.test(r.url())) errors.push(r.url().slice(0, 100));
  });
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 200));
  });
  // The self-contained HTML includes all original paintings. Allow the
  // normal Playwright load timeout for transferring it to Chromium, then
  // enforce the shorter limit on every interaction.
  await page.setContent(html, { timeout: 30_000 });
  page.setDefaultTimeout(7500);
  assert.deepEqual(errors, []);
  const text = async (s) => page.locator(s).innerText();
  const shots = async (name) =>
    page.screenshot({ path: join(dest, name + ".jpg"), quality: 90 });
  const dataset = JSON.parse(await page.locator("#record").textContent());
  const { pictures, summary, joint, reviews, stress, pending } = dataset;
  assert.equal(pending, proof);
  assert.equal(pictures.length, 45);
  assert.equal(new Set(pictures.map((p) => p.image)).size, 45);
  assert.deepEqual(summary, gate.report);
  assert.equal(reviews.length, 3);
  assert((await text("#lead")).includes(String(joint)));
  assert((await text("#kpis")).includes(String(summary.representative.triple)));
  assert((await text("#estimate")).includes(gate.budget.estimate.toFixed(4)));
  assert.equal(await page.locator("#problems button").count(), 45 - joint);
  assert.equal(await page.locator("#cards article").count(), 6);
  assert.equal(await page.locator("#trials tbody tr").count(), 3);
  assert.equal(await page.locator("#reviews tbody tr").count(), 4);
  const bill = await page
    .locator("#bill tbody tr:last-child td")
    .allTextContents();
  assert.equal(Number(bill[1]), gate.budget.calls);
  assert.equal(bill.at(-1), gate.budget.estimate.toFixed(4));
  if (!proof) {
    assert(gate.passed);
    assert(await page.isVisible("#order"));
    assert.equal(
      await page.locator("#pairReasons h4").count(),
      gate.comparison.switched.total,
    );
    assert.equal(gate.comparison.all.total, reviews[2].answered);
    assert.equal(await page.locator("#pairResults tbody tr").count(), 2);
    assert.equal(stress.delivery.pictures, 55);
    assert.equal(joint, gate.common.filter((p) => p.joint).length);
    assert.equal(await page.locator("#other button").count(), 10);
    assert.equal(
      stress.other.filter((r) => r.split === "control" && !r.prompt).length,
      4,
    );
    assert.deepEqual(gate.challenge.stats, stress.stats);
    assert.deepEqual(dataset.stability, gate.stability);
    for (const k of ["current", "prior"]) {
      const row = gate.stability[k];
      assert(row.close <= row.matched && row.matched <= row.qualified);
      assert((await text("#stability")).includes(String(row.close)));
    }
    assert(
      (await text("#quality")).includes(String(stress.stats.representative)),
    );
    await page.evaluate(async () =>
      Promise.all(
        Array.from(document.querySelectorAll("#other img"), (el) => {
          el.loading = "eager";
          return el.decode();
        }),
      ),
    );
  }
  if (!proof) {
    await page.setViewportSize({ width: 375, height: 720 });
    await page.locator("#missedExtra summary").click();
    assert.equal(
      await page.locator(".compressed").count(),
      stress.missed.length,
    );
    assert(stress.missed.length >= stress.stats.missing.length);
    for (const r of stress.other.concat(stress.missed)) {
      await page.locator('[data-extra="' + r.id + '"]').click();
      assert.equal(await text("#artTitle"), r.title);
      await page.locator("#zoom img").evaluate((im) => im.decode());
      assert.equal(await page.locator("#zoom .ring").count(), r.pick ? 1 : 0);
      assert(
        await page
          .locator("dialog")
          .evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
      );
      await page.keyboard.press("Escape");
    }
    await page.locator("#missedExtra summary").click();
    assert((await text("#pairNote")).includes("鳳城公主"));
    await page.locator("#order summary").click();
    assert((await text("#pairReasons")).includes("第 2 次"));
    await page.locator("#order summary").click();
    for (const width of [320, 1160]) {
      await page.setViewportSize({ width, height: 820 });
      for (const id of ["order", "stress", "cost"]) {
        await page.locator("#" + id).evaluate((el) => el.scrollIntoView());
        await shots(id + "-" + width);
      }
    }
  }
  async function checkLayout(width) {
    const overflow = await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          ".wrap,details,table,.table,.record,.byline,.grid article,.hero,.tools,footer",
        ),
      ]
        .filter(
          (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1,
        )
        .map((el) => [
          el.id || el.className || el.tagName,
          el.scrollWidth,
          el.clientWidth,
        ]),
    );
    assert.deepEqual(
      overflow,
      [],
      width + " 布局越界 " + JSON.stringify(overflow.slice(0, 3)),
    );
  }
  for (const [width, height] of [
    [1160, 860],
    [768, 920],
    [390, 844],
    [375, 667],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    await checkLayout(width);
    await shots("overview-" + width);
    await page.locator("#heroPair .photo").last().click();
    assert(await page.isVisible("dialog[open]"));
    assert((await text("#artTitle")).includes("仙女图"));
    const bounds = await page.locator("#zoom img").boundingBox();
    assert(
      bounds &&
        bounds.width > 70 &&
        bounds.height > 120 &&
        bounds.x >= 0 &&
        bounds.x + bounds.width <= width,
    );
    await page.click("dialog button");
    await page.fill("#query", "仙女图");
    assert.equal(await page.locator("#cards article").count(), 1);
    await page.click("#cards summary");
    assert((await text("#cards details")).includes("附近"));
    await checkLayout(width);
    await page.evaluate(() =>
      document.querySelector("#cards").scrollIntoView(),
    );
    await shots("detail-" + width);
    await page.check("#unmarked");
    assert.equal(await page.locator("#cards .ring:visible").count(), 0);
    await page.uncheck("#unmarked");
    assert.equal(await page.locator("#cards .ring:visible").count(), 2);
    await page.fill("#query", "");
    await page.locator("#filters button").nth(1).click();
    assert(
      (await text("#found")).includes(
        String(summary.representative.gain.length),
      ),
    );
    await page.locator("#filters button").nth(2).click();
    assert.equal(
      await page.locator("#cards article").count(),
      Math.min(6, 45 - joint),
    );
    await page.locator("#filters button").first().click();
    await page.fill("#query", "不存在");
    assert.equal(await page.locator("#cards article").count(), 0);
    await page.fill("#query", "");
    assert.deepEqual(errors, []);
  }
  for (const button of await page.locator("#problems button").all()) {
    await button.click();
    const id = await page.inputValue("#query"),
      r = pictures.find((p) => p.id === id);
    assert(
      r.failed.length && (await page.locator("#cards article").count()) === 1,
    );
    assert.equal(
      await page
        .locator("#runs button")
        .nth(r.failed[0])
        .getAttribute("aria-pressed"),
      "true",
    );
  }
  await page.fill("#query", "");
  for (let i = 0; i < 5 && (await page.isVisible("#more")); i++)
    await page.click("#more");
  assert.equal(await page.locator("#cards article").count(), 45);
  for (const [i, n] of summary.stats.entries()) {
    await page.locator("#runs button").nth(i).click();
    assert.equal(
      await page.locator("#cards [data-side=now]").count(),
      n.primary,
    );
    for (const width of [320, 375, 700, 1160]) {
      await page.setViewportSize({ width, height: 840 });
      const issues = await page.evaluate(async () => {
        const db = JSON.parse(document.querySelector("#record").textContent);
        const invalid = [];
        const box = (el) => el.getBoundingClientRect();
        for (const button of document.querySelectorAll(".photo")) {
          const img = button.querySelector("img");
          await img.decode();
          const container = box(button),
            canvas = box(button.querySelector(".canvas")),
            image = box(img),
            circle = box(button.querySelector(".ring"));
          const { id, run, side } = button.dataset,
            r = db.pictures.find((p) => p.id === id);
          const p = r.attempts[Number(run)][side];
          const dx = Math.abs(
            ((p.sample[0] + 0.5) / r.size[0]) * image.width +
              image.left -
              circle.left -
              circle.width / 2,
          );
          const dy = Math.abs(
            ((p.sample[1] + 0.5) / r.size[1]) * image.height +
              image.top -
              circle.top -
              circle.height / 2,
          );
          if (
            canvas.width < 5 ||
            canvas.height < 5 ||
            canvas.width > container.width + 1 ||
            canvas.height > container.height + 1 ||
            dx > 0.2 ||
            dy > 0.2 ||
            circle.top < canvas.top - 0.75 ||
            circle.bottom > canvas.bottom + 0.75 ||
            circle.left < canvas.left - 0.75 ||
            circle.right > canvas.right + 0.75
          )
            invalid.push({
              id,
              run,
              side,
              w: canvas.width,
              h: canvas.height,
              dx,
              dy,
            });
        }
        return invalid;
      });
      assert.deepEqual(
        issues,
        [],
        width + " 白圈越界 " + JSON.stringify(issues.slice(0, 3)),
      );
      await checkLayout(width);
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    "离线验收报告已核对",
    file,
    "三轮、45 幅、5 种布局，新增 700 像素窄双列，检验图像坐标与筛选、对话框，无外部请求",
  );
} finally {
  await browser.close();
}
