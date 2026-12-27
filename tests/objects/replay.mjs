// Reuse recorded geometry, never call a model. The checked rectangles are
// deliberately smaller than the objects and are not inputs to the analyser.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { chromium } from "playwright-core";
import { build } from "esbuild";

const records = JSON.parse(
  readFileSync(new URL("./records.json", import.meta.url)),
);
const protocol = JSON.parse(
  readFileSync(new URL("./protocol.json", import.meta.url)),
);
const zones = {
  A05: [204, 226, 272, 453],
  A06: [466, 410, 514, 534],
  L16: [126, 580, 164, 604],
  L19: [198, 243, 256, 302],
  N02: [542, 409, 591, 513],
  N05: [291, 726, 411, 833],
  R65: [932, 490, 986, 553],
  R80: [146, 542, 263, 597],
  R85: [272, 568, 350, 636],
  X02: [220, 872, 800, 911],
};
const originals = process.argv[2];
const paths = new Map();
if (originals) {
  for (const f of readdirSync(originals, {
    withFileTypes: true,
    recursive: true,
  })) {
    if (!f.isFile() || !/[.](png|jpe?g|webp)$/i.test(f.name)) continue;
    const file = join(f.parentPath, f.name);
    paths.set(
      createHash("sha256").update(readFileSync(file)).digest("hex"),
      file,
    );
  }
}
const bundle = await build({
  entryPoints: ["studio/objects/analyze.mjs"],
  bundle: true,
  format: "iife",
  globalName: "furniture",
  write: false,
});
const executablePath =
  process.env.CHROME ||
  ["/usr/bin/chromium", "/usr/bin/google-chrome"].find(existsSync);
const browser = await chromium.launch({ executablePath });
let tested = 0,
  passed = 0,
  supplement = 0,
  positive = 0;
try {
  const page = await browser.newPage();
  await page.context().setOffline(true);
  await page.setContent('<input type="file">');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const row of records.rows.filter((r) => r.detail)) {
    const { id, sha, detail, decision } = row;
    const src = originals
      ? paths.get(sha)
      : resolve("cloak/friends50/" + id + ".jpg");
    if (!originals && !existsSync(src)) continue;
    assert.ok(src, "缺少原始文件 " + id);
    await page.setInputFiles("input", src);
    tested++;
    for (const edge of [0, 720, 540]) {
      const result = await page.evaluate(
        async ({ detail, edge }) => {
          let file = document.querySelector("input").files[0];
          if (edge) {
            const full = await createImageBitmap(file);
            const k = edge / Math.max(full.width, full.height);
            const c = new OffscreenCanvas(
              Math.round(full.width * k),
              Math.round(full.height * k),
            );
            const ctx = c.getContext("2d");
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(full, 0, 0, c.width, c.height);
            full.close();
            file = await c.convertToBlob({ type: "image/jpeg", quality: 0.87 });
          }
          const { width, height, results } = await furniture.analyze(
            file,
            async () => detail,
          );
          const bitmap = await createImageBitmap(file);
          for (const candidate of results) {
            delete candidate.overlay;
            if (!candidate.point) continue;
            const { x, y, hex } = candidate.point;
            const ctx = new OffscreenCanvas(1, 1).getContext("2d");
            ctx.drawImage(bitmap, -x, -y);
            const actual = Array.from(
              ctx.getImageData(0, 0, 1, 1).data.slice(0, 3),
            )
              .map((v) => v.toString(16).padStart(2, "0"))
              .join("");
            if ("#" + actual.toUpperCase() !== hex)
              throw Error("原图像素回读失败");
          }
          bitmap.close();
          return { width, height, results };
        },
        { detail, edge },
      );
      const { results, width, height } = result;
      assert.equal(results[0]?.decision ?? "none", decision, id + " / " + edge);
      const accepted = results.filter((r) => r.point);
      assert.equal(accepted.length, zones[id] ? 1 : 0, id);
      for (const { point, metrics } of accepted) {
        const x = ((point.x + 0.5) * 1000) / width,
          y = ((point.y + 0.5) * 1000) / height;
        const [l, t, r, b] = zones[id];
        assert.ok(
          x >= l && x <= r && y >= t && y <= b,
          id + " 取样点离开已核对的实面",
        );
        assert.ok(
          metrics.full >= protocol.criteria.minOriginalFraction &&
            metrics.local >= protocol.criteria.minViewFraction,
        );
        assert.ok(metrics.diameter >= protocol.criteria.minDiameterAt160);
        if (!edge) {
          passed++;
          if (records.supplement.includes(id)) supplement++;
          if (id in protocol.positiveControls) positive++;
        }
      }
    }
    console.log(id, decision, "三档一致");
  }
  if (originals) {
    assert.equal(tested, 17 + records.supplement.length);
    assert.ok(positive >= protocol.criteria.minPositiveControlsPassed);
    assert.equal(passed - supplement, 8);
    assert.equal(supplement, 2);
  } else assert.ok(tested >= 8 && passed >= 1);
  console.log(
    originals ? "原始文件" : "仓库缩图",
    tested,
    "幅，家具实色通过",
    passed,
    "幅",
  );
} finally {
  await browser.close();
}
