import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { gallery } from "../src/gallery.ts";
import { outlines } from "../src/outlines.ts";
import assert from "node:assert/strict";
const code = await build({
  entryPoints: ["src/art.ts"],
  bundle: true,
  format: "iife",
  globalName: "painting",
  write: false,
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: code.outputFiles[0].text });
  const works = gallery.filter((a) => outlines[a.id]);
  assert.equal(works.length, 10);
  const sheet = await page.evaluate(
    async (works) => {
      const sheet = document.createElement("canvas");
      sheet.width = 1260;
      sheet.height = works.length * 232 + 80;
      const c = sheet.getContext("2d");
      c.fillStyle = "#fff7e5";
      c.fillRect(0, 0, sheet.width, sheet.height);
      c.textAlign = "center";
      c.fillStyle = "#9f2118";
      c.font = "bold 29px serif";
      ["画中原色", "留白部位", "试色示意"].forEach((s, i) =>
        c.fillText(s, 210 + 420 * i, 52),
      );
      for (const [n, a] of works.entries()) {
        const img = new Image();
        img.src = a.src;
        await img.decode();
        const layer = document
          .createElement("canvas")
          .getContext("2d", { willReadFrequently: true });
        const draw = painting.artwork(layer, img, a);
        const { w, h } = a,
          scale = Math.min(400 / w, 185 / h),
          y = 80 + n * 232;
        function stamp(i, label) {
          const cx = 210 + 420 * i;
          c.drawImage(
            layer.canvas,
            cx - (w * scale) / 2,
            y + (185 - h * scale) / 2,
            w * scale,
            h * scale,
          );
          c.fillStyle = "#154441";
          c.font = "bold 20px serif";
          c.fillText(label, cx, y + 211);
        }
        draw(null);
        stamp(0, a.title);
        const read = () => layer.getImageData(0, 0, w, h).data;
        const original = read();
        const seen = new Set();
        for (let j = 0; j < 2; j++) {
          draw(a.parts.map((_, k) => (k === j ? null : undefined)));
          const white = read();
          let size = 0;
          for (let i = 0; i < original.length; i += 4)
            if (Math.abs(original[i] - white[i]) > 5) {
              if (seen.has(i)) throw Error(a.title + " overlap");
              seen.add(i);
              size++;
            }
          if (size < 500) throw Error(a.title + " empty");
          stamp(j + 1, a.parts[j].name);
        }
        draw([undefined, "#175DA5"]);
        stamp(2, a.parts[1].name);
      }
      return sheet.toDataURL("image/jpeg", 0.92);
    },
    works.map((a) => ({
      ...a,
      src:
        "data:image/jpeg;base64," +
        readFileSync("assets/art/" + a.id + ".jpg").toString("base64"),
    })),
  );
  writeFileSync(
    "docs/contours.jpg",
    Buffer.from(sheet.split(",")[1], "base64"),
  );
} finally {
  await browser.close();
}
