// Check the tiny working set separately. Never let a shortlist set the
// denominator of main acceptance.
import { chromium } from "playwright-core";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import assert from "node:assert/strict";
import { read, fingerprint } from "../studio/portrait/cache.mjs";
import { out, series } from "../studio/selection/capture.mjs";
import { recipeOverlap, limits } from "../studio/palette.ts";
import { lab, pigments } from "../src/core.ts";
import { replay } from "../studio/strokeCheck.mjs";
import { settings } from "../studio/selection/evidence.mjs";
const gate = read(join(out, "acceptance.json"));
const summary = read(join(out, "shortlist.json"));
const bundle = readFileSync(
  process.env.SELECTION_DECK_PATH || join(out, "shortlist.zip"),
);
assert.equal(fingerprint(bundle), summary.bundle);
const data = unzipSync(bundle);
const html = strFromU8(data["report.html"]);
assert.equal(fingerprint(html), summary.report);
assert.equal(
  html,
  readFileSync(
    process.env.SELECTION_DEMO_PATH || join(out, "shortlist.html"),
    "utf8",
  ),
);
const all = JSON.parse(strFromU8(data["palette.json"]));
const list = Buffer.from(data["questions.csv"]).toString("utf8").split("\r\n");
const submitted = read(join(series(3), "browser/palette.json"));
const csv = readFileSync(
  join(series(3), "browser/questions.csv"),
  "utf8",
).split("\r\n");
const compressed = read(join(out, "variants/results.json")).compressed;
const ids = gate.common
  .filter((r, i) => {
    const t = compressed[i],
      v = gate.challenge.blind.list[i];
    assert(r.id === t.id && t.id === v.id);
    return r.joint && t.representative && v.pass;
  })
  .map((r) => r.id);
assert.deepEqual(ids.slice().sort(), summary.ids.slice().sort());
assert.equal(ids.length, summary.total);
assert(gate.passed && gate.common.length === 45 && all.length === ids.length);
assert.equal(list.length, all.length + 1);
assert.equal(list[0], csv[0]);
assert.equal(Object.keys(data).length, all.length + 4);
let same = 0;
for (const [i, t] of all.entries()) {
  const { artworkId, title, repeatCheck, ...p } = t;
  assert.equal(artworkId, summary.ids[i]);
  assert(title && ids.includes(artworkId));
  const index = submitted.findIndex((r) => r.folder === p.folder);
  assert(index >= 0);
  assert.deepEqual(p, submitted[index]);
  assert.equal(list[i + 1], csv[index + 1]);
  assert.equal(
    replay(
      p,
      p.recipe.map((k) => [pigments.indexOf(k), false]),
    ).rating,
    p.score,
  );
  assert(p.recipe.length >= 7 && p.recipe.length <= 20 && p.score >= 99);
  const bytes = data[p.frame.file];
  assert(bytes?.byteLength > 50);
  const info = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.deepEqual(
    [info.getUint32(16), info.getUint32(20)],
    p.frame.focus.slice(2),
  );
  const marks = repeatCheck.valuesByRound;
  assert.equal(marks.length, 4);
  assert.equal(marks[2].color, p.color);
  const samePiece = marks.every((m) => m.target === marks[0].target);
  let largest = 0;
  for (const a of marks)
    for (const b of marks)
      largest = Math.max(
        largest,
        Math.hypot(...lab(a.color).map((v, j) => v - lab(b.color)[j])),
      );
  assert.equal(samePiece, repeatCheck.onePiece);
  assert.equal(largest, repeatCheck.farthest);
  assert.equal(
    samePiece && largest <= settings.evidence.radius,
    repeatCheck.close,
  );
  same += Number(repeatCheck.close);
}
assert.equal(same, summary.common);
for (const [i, t] of all.slice(1).entries()) {
  const a = all[i];
  const distance = Math.hypot(
    ...lab(t.color).map((v, j) => v - lab(a.color)[j]),
  );
  assert(distance >= limits.neighborDistance);
  assert(recipeOverlap(a.recipe, t.recipe) <= limits.neighborOverlap);
}
const dir = join(out, "screens");
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage(),
    errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("request", (r) => errors.push(r.url().slice(0, 100)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 130));
  });
  await page.setContent(html);
  await page.evaluate(async () =>
    Promise.all(Array.from(document.images, (image) => image.decode())),
  );
  assert.equal(await page.locator("article").count(), ids.length);
  assert.deepEqual(errors, []);
  for (const [width, height] of [
    [320, 568],
    [375, 800],
    [600, 900],
    [768, 980],
    [1230, 970],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({
      path: join(dir, "deck-" + width + ".jpg"),
      quality: 90,
    });
    await page.click('[for="hide"]');
    assert.equal(
      await page
        .locator(".swatch:visible,.answer:visible,.frame i:visible")
        .count(),
      0,
    );
    await page.click('[for="hide"]');
    assert.equal(await page.locator(".frame i:visible").count(), ids.length);
    await page.locator("summary").first().click();
    assert(
      (await page.locator("details").first().innerText()).includes(
        all[0].recipe.join(" · "),
      ),
    );
    await page.locator("summary").first().click();
    for (const full of [false, true]) {
      if (full) await page.click('[for="full"]');
      const issues = await page.evaluate(
        ({ all, full }) => {
          const invalid = [];
          const box = (el) => el.getBoundingClientRect();
          if (document.documentElement.scrollWidth > innerWidth + 1)
            invalid.push("scroll");
          for (const [i, el] of [
            ...document.querySelectorAll("article"),
          ].entries()) {
            const p = all[i],
              pic = box(el.querySelector(".picture")),
              frame = box(el.querySelector(".frame")),
              circle = box(el.querySelector("i")),
              img = box(el.querySelector("img"));
            const [sx, sy] = full ? p.sample : p.frame.localSample;
            const dx = Math.abs(
              ((sx + 0.5) / p.dim[0]) * frame.width +
                frame.left -
                circle.left -
                circle.width / 2,
            );
            const dy = Math.abs(
              ((sy + 0.5) / p.dim[1]) * frame.height +
                frame.top -
                circle.top -
                circle.height / 2,
            );
            const matches =
              el.dataset.code === p.artworkId &&
              el.innerText.includes(p.title) &&
              el.innerText.includes(p.color) &&
              el.innerText.includes(p.frame.prompt);
            if (
              !matches ||
              frame.width < 6 ||
              frame.width > pic.width + 1 ||
              frame.height > pic.height + 1 ||
              img.width < frame.width - 0.2 ||
              img.height < frame.height - 0.2 ||
              dx > 0.18 ||
              dy > 0.18 ||
              circle.top < frame.top - 0.6 ||
              circle.bottom > frame.bottom + 0.6 ||
              circle.left < frame.left - 0.6 ||
              circle.right > frame.right + 0.6 ||
              el.clientWidth + 1 < el.scrollWidth
            )
              invalid.push({ id: p.artworkId, full, dx, dy, matches });
          }
          return invalid;
        },
        {
          all: all.map((p) => ({
            ...p,
            dim: full ? p.selectionFocus.slice(2) : p.frame.focus.slice(2),
          })),
          full,
        },
      );
      assert.deepEqual(
        issues,
        [],
        width + " 题面异常 " + JSON.stringify(issues.slice(0, 3)),
      );
      if (full) await page.click('[for="full"]');
    }
    if (width === 1230) {
      const groups = await page
        .locator("article")
        .evaluateAll((els) => [...new Set(els.map((el) => el.offsetTop))]);
      for (let i = 0; i < groups.length; i += 2) {
        await page.evaluate((top) => scrollTo(0, top - 76), groups[i]);
        await page.screenshot({
          path: join(dir, "batch-" + (1 + i / 2) + ".jpg"),
          quality: 93,
        });
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    "样题包独立通过",
    ids.length,
    "题",
    same,
    "题均为同件近色，已核验取样、配方、ZIP 和离线显示",
  );
} finally {
  await browser.close();
}
