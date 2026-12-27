import { chromium } from "playwright-core";
import { readFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import assert from "node:assert/strict";
const inputs = process.argv.slice(2);
assert(inputs.length, "请指定图片或 ZIP");
const origin = "http://127.0.0.1:" + Number(process.env.SAM_PORT || 4188);
const health = await (await fetch(origin + "/health")).json();
assert(
  health.cache_only || process.env.LIVE_SAM === "1",
  "真实 API 自测需设置 LIVE_SAM=1",
);
const out = resolve(process.env.OUT || "web/sam-audit");
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
  env: { PATH: process.env.PATH, HOME: process.env.HOME },
});
try {
  const p = await b.newPage();
  await p.goto(origin);
  await p.check("#ai");
  await p.setInputFiles("#files", inputs);
  await p.waitForFunction(
    () => !document.querySelector("#report").disabled,
    null,
    { timeout: 3600000 },
  );
  for (const [id, path] of [
    ["export", "result.zip"],
    ["report", "report.html"],
  ]) {
    const dl = p.waitForEvent("download");
    await p.click("#" + id);
    await (await dl).saveAs(join(out, path));
  }
  const files = unzipSync(readFileSync(join(out, "result.zip")));
  const json = (n) => JSON.parse(strFromU8(files[n]));
  const manifest = json("manifest.json");
  assert(manifest.length);
  let sam = 0;
  for (const entry of manifest) {
    console.log(entry.source, entry.review || "完成");
    assert(entry.folder, entry.review);
    const base = entry.folder + "/";
    const meta = json(base + "analysis.json");
    assert(meta.vision);
    for (const check of json(base + "audit.json"))
      assert.deepEqual(check.errors, []);
    if (meta.vision.sam2?.positive) {
      sam++;
      assert(meta.parts.length && files[base + meta.parts[0].mask]);
    }
  }
  console.log("SAM 2 输出", sam, "/", manifest.length);
} finally {
  await b.close();
}
