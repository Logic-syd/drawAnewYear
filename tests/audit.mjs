import { chromium } from "playwright-core";
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { lab, Game, pigments, score } from "../src/core.ts";
import assert from "node:assert/strict";
import { prominent } from "../studio/visibility.ts";
import { recipeOverlap, planDyes } from "../studio/palette.ts";
const out = resolve(process.env.OUT || "web/audit");
mkdirSync(out, { recursive: true });
const inputs = process.argv.slice(2).map((p) => resolve(p));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const apart = (a, b) =>
  Math.hypot(...lab(a.color).map((v, i) => v - lab(b.color)[i]));
const uri = (b) => "data:image/png;base64," + Buffer.from(b).toString("base64");
try {
  const page = await browser.newPage({
    viewport: { width: 1140, height: 840 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setContent(readFileSync("web/丹青工坊.html", "utf8"));
  if (inputs.length) await page.setInputFiles("#files", inputs);
  else await page.click("#demo");
  await page.waitForFunction(
    () => !document.querySelector("#report").disabled,
    null,
    { timeout: 600000 },
  );
  for (const [id, path] of [
    ["report", "report.html"],
    ["export", "result.zip"],
  ]) {
    const download = page.waitForEvent("download", { timeout: 120000 });
    await page.click("#" + id);
    await (await download).saveAs(join(out, path));
  }
  const files = unzipSync(readFileSync(join(out, "result.zip")));
  assert(
    Buffer.from(files["report.html"]).equals(
      readFileSync(join(out, "report.html")),
    ),
  );
  const json = (path) => JSON.parse(strFromU8(files[path]));
  const manifest = json("manifest.json");
  const shortlist = json("shortlist.json");
  const palette = json("palette.json");
  const swatches = [];
  const distances = [],
    overlaps = [];
  assert.equal(new Set(palette.map((p) => p.folder)).size, palette.length);
  for (const [j, p] of palette.entries()) {
    assert(prominent(p.visibility));
    assert(p.recipe.length >= 7 && p.recipe.length <= 20);
    if (j) {
      distances.push(apart(p, palette[j - 1]));
      overlaps.push(recipeOverlap(p.recipe, palette[j - 1].recipe));
    }
  }
  const summary = {
    images: manifest.length,
    decoded: 0,
    areas: 0,
    passed: 0,
    nearWithin: 0,
    nearLeads: 0,
    selected: shortlist.length,
    dyeCandidates: 0,
    dyeTargets: palette.length,
    neighborMin: distances.length ? Math.min(...distances) : null,
    neighborMaxOverlap: overlaps.length ? Math.max(...overlaps) : null,
    failures: [],
    review: [],
    benchmark: [],
  };
  const leads = [];
  assert(manifest.length);
  for (const [j, p] of shortlist.entries()) {
    assert(p.passed && files[p.folder + "/" + p.mask]);
    assert(
      shortlist
        .slice(0, j)
        .every(
          (q) => apart(p, q) >= 0.085 && p.recipe.join() != q.recipe.join(),
        ),
    );
  }
  for (const item of manifest) {
    if (item.review) summary.review.push([item.source, item.review]);
    if (!item.folder) {
      summary.failures.push(item.source);
      continue;
    }
    summary.decoded++;
    const root = item.folder + "/",
      meta = json(root + "analysis.json"),
      checks = json(root + "audit.json");
    // Check new dye swatches against the exported base, even for maskless pictures.
    const colors = await page.evaluate(
      async ({ src, points }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = new OffscreenCanvas(img.width, img.height);
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        return points.map(
          ([x, y]) =>
            "#" +
            Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3), (n) =>
              n.toString(16).padStart(2, "0"),
            )
              .join("")
              .toUpperCase(),
        );
      },
      {
        src: uri(files[root + "image.png"]),
        points: meta.swatches.map((p) => p.sample),
      },
    );
    for (const [index, p] of meta.swatches.entries()) {
      assert.equal(colors[index], p.color);
      const g = new Game();
      for (const name of p.recipe) g.add(pigments.indexOf(name));
      assert.equal(g.mixed, p.mixed);
      assert.equal(score(p.color, g.mixed), p.score);
      assert(p.score >= 99 && p.passed);
      swatches.push({ ...p, folder: item.folder, source: item.source });
    }
    const [lead] = meta.parts;
    if (lead) {
      if (leads.some((q) => apart(lead, q) < 0.06)) summary.nearLeads++;
      leads.push(lead);
    }
    assert.equal(meta.parts.length, checks.length);
    for (const [j, p] of meta.parts.entries()) {
      if (checks[j].errors.length)
        summary.failures.push([item.source, p.mask, checks[j].errors]);
      if (meta.parts.slice(0, j).some((q) => apart(p, q) < 0.1))
        summary.nearWithin++;
      const g = new Game();
      for (const name of p.recipe) g.add(pigments.indexOf(name));
      assert.equal(g.mixed, p.mixed);
      assert.equal(score(p.color, g.mixed), p.score);
      summary.areas++;
      if (p.score >= 99) summary.passed++;
    }
  }
  summary.dyeCandidates = swatches.length;
  assert.deepEqual(palette, planDyes(swatches));
  assert.deepEqual(palette, planDyes([...swatches].reverse()));
  await page.setContent(strFromU8(files["report.html"]));
  assert.equal(await page.locator(".dyes .detail").count(), palette.length);
  if (palette.length) {
    const visible = () =>
      page
        .locator(".dyes .print")
        .first()
        .evaluate((el) => getComputedStyle(el, "::after").display !== "none");
    assert(await visible());
    await page.check("#hideMarkers");
    assert(!(await visible()));
    await page.uncheck("#hideMarkers");
  }
  await page.evaluate(() =>
    Promise.all(Array.from(document.images, (i) => i.decode())),
  );
  assert.equal(await page.locator("section").count(), manifest.length);
  await page.screenshot({
    path: join(out, "review.jpg"),
    quality: 90,
    fullPage: manifest.length <= 12,
  });
  if (!inputs.length) {
    const code = await build({
      entryPoints: ["src/art.ts"],
      bundle: true,
      format: "iife",
      globalName: "painting",
      write: false,
    });
    await page.addScriptTag({ content: code.outputFiles[0].text });
    const meta = json("0001/analysis.json");
    summary.benchmark = await page.evaluate(
      async ({ src, masks }) => {
        const image = async (url) => {
          const im = new Image();
          im.src = url;
          await im.decode();
          return im;
        };
        const c = document.createElement("canvas");
        c.width = 600;
        c.height = 1121;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        const pixels = () => ctx.getImageData(0, 0, c.width, c.height).data;
        const data = [];
        for (const m of masks) {
          ctx.clearRect(0, 0, c.width, c.height);
          ctx.drawImage(await image(m), 0, 0);
          data.push(pixels());
        }
        const draw = painting.portrait(ctx, await image(src));
        return ["外衣", "裙摆", "妆匣"].map((region, j) => {
          draw([0, 1, 2].map((i) => (i === j ? "#000000" : undefined)));
          const dark = pixels();
          draw([0, 1, 2].map((i) => (i === j ? "#FFFFFF" : undefined)));
          const light = pixels();
          return data
            .map((mask, index) => {
              let hits = 0,
                trueArea = 0,
                size = 0;
              for (let k = 0; k < light.length; k += 4) {
                const a = light[k] - dark[k] > 60,
                  b = mask[k + 3] >= 128;
                if (a) trueArea++;
                if (b) size++;
                if (a && b) hits++;
              }
              return {
                region,
                mask: index + 1,
                coverage: +(hits / trueArea).toFixed(3),
                precision: +(hits / size).toFixed(3),
                iou: +(hits / (size + trueArea - hits)).toFixed(3),
              };
            })
            .sort((a, b) => b.iou - a.iou)[0];
        });
      },
      {
        src: uri(files["0001/image.png"]),
        masks: meta.parts.map((p) => uri(files["0001/" + p.mask])),
      },
    );
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    join(out, "audit-summary.json"),
    JSON.stringify(summary, null, 2),
  );
  console.log(summary);
  if (summary.failures.length || summary.nearWithin) process.exitCode = 1;
} finally {
  await browser.close();
}
