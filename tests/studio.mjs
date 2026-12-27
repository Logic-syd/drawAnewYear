import { chromium } from "playwright-core";
import { readFileSync, readdirSync } from "node:fs";
import { zipSync, unzipSync, strFromU8 } from "fflate";
import assert from "node:assert/strict";
import { lab, mix, score, pigments } from "../src/core.ts";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1250, height: 940 },
  });
  page.on("pageerror", (e) => console.log(e.message.slice(0, 200)));
  await page.setContent(readFileSync("web/丹青工坊.html", "utf8"));
  const wait = () =>
    page.waitForFunction(
      () => !document.querySelector("#export").disabled,
      null,
      { timeout: 150000 },
    );
  async function save(path) {
    const download = page.waitForEvent("download");
    await page.click("#export");
    await (await download).saveAs(path);
    const files = unzipSync(readFileSync(path)),
      manifest = JSON.parse(strFromU8(files["manifest.json"]));
    const shortlist = JSON.parse(strFromU8(files["shortlist.json"]));
    const apart = (a, b) =>
      Math.hypot(...lab(a.color).map((v, i) => v - lab(b.color)[i]));
    for (const [i, p] of shortlist.entries()) {
      assert(p.passed && files[p.folder + "/" + p.mask]);
      assert(
        shortlist
          .slice(0, i)
          .every(
            (q) => apart(q, p) >= 0.085 && p.recipe.join() !== q.recipe.join(),
          ),
      );
    }
    console.log("shortlist", shortlist.length);
    let total = 0,
      passed = 0;
    for (const entry of manifest) {
      if (!entry.folder) continue;
      const root = entry.folder + "/";
      const data = JSON.parse(strFromU8(files[root + "analysis.json"]));
      assert(data.parts.length <= 3);
      for (const [j, part] of data.parts.entries()) {
        assert(data.parts.slice(0, j).every((q) => apart(q, part) >= 0.1));
        assert(files[root + part.mask]);
        const c = mix(part.recipe.map((p) => pigments.indexOf(p)));
        assert.equal(c, part.mixed);
        assert.equal(score(c, part.color), part.score);
        total++;
        if (part.passed) passed++;
      }
    }
    console.log(
      path,
      manifest.length,
      total,
      passed,
      manifest.filter((m) => m.review).length,
    );
    return manifest;
  }
  await page.click("#demo");
  await wait();
  await page.screenshot({ path: "/tmp/batch.png", fullPage: true });
  const first = await save("/tmp/demo.zip");
  assert.equal(first.length, 4);
  assert(first.every((i) => i.regions > 0));
  page.on("dialog", (d) => d.accept());
  await page.click("#clear");
  await page.setInputFiles("#files", {
    name: "batch.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(
      zipSync({
        "one.jpg": readFileSync("assets/mirror.jpg"),
        "damaged.png": new Uint8Array(0),
        "folder/two.jpg": readFileSync("assets/art/8.jpg"),
      }),
    ),
  });
  await wait();
  const mixed = await save("/tmp/mixed.zip");
  assert.equal(mixed.length, 3);
  assert.equal(mixed.filter((i) => i.folder).length, 2);
  await page.click("#clear");
  await page.setInputFiles("#files", [
    "assets/mirror.jpg",
    ...readdirSync("assets/art")
      .filter((n) => n.endsWith(".jpg"))
      .map((n) => "assets/art/" + n),
  ]);
  await wait();
  const all = await save("/tmp/all50.zip");
  assert.equal(all.length, 50);
  assert(all.every((i) => i.folder));
} finally {
  await browser.close();
}
