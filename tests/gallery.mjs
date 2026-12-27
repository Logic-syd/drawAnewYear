import { build } from "esbuild";
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync } from "node:fs";
import { gallery } from "../src/gallery.ts";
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
  await page.setContent('<canvas width="1500" height="2740"></canvas>');
  await page.evaluate(() => {
    const c = document.querySelector("canvas").getContext("2d");
    c.fillStyle = "#fffaee";
    c.fillRect(0, 0, 1500, 2740);
    c.fillStyle = "#9f241b";
    c.fillRect(0, 0, 1500, 110);
    c.fillStyle = "#ffe2a6";
    c.font = "bold 44px serif";
    c.fillText("画个中国年   ·   五十幅画", 40, 71);
  });
  for (const [index, art] of gallery.entries()) {
    const src =
      "data:image/jpeg;base64," +
      readFileSync(
        "assets/" + (index ? "art/" : "") + art.id + ".jpg",
      ).toString("base64");
    await page.evaluate(
      async ({ src, index, art }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const { w, h } = art;
        if (img.width !== w || img.height !== h) throw Error(art.title);
        const c = document
          .createElement("canvas")
          .getContext("2d", { willReadFrequently: true });
        const draw = painting.artwork(c, img, art);
        draw(null);
        const read = () => c.getImageData(0, 0, w, h).data;
        const original = read();
        art.parts.forEach(({ sample: [x, y], name, color }, j) => {
          const fill = (v) =>
            draw(art.parts.map((_, k) => (j === k ? v : undefined)));
          const i = 4 * (y * w + x);
          const check = (v, msg) => {
            if (!v) throw Error(art.title + name + msg);
          };
          fill(null);
          const white = read();
          for (let k = 0; k < 3; k++) {
            check(
              Math.abs(
                original[i + k] -
                  parseInt(color.slice(1 + 2 * k, 3 + 2 * k), 16),
              ) <= 5,
              "取样",
            );
            check(white[i + k] >= 235, "留白 " + white[i + k]);
          }
          fill("#342365");
          check(read()[i] < 180, "上色");
          draw(null);
          check(
            read().every((v, k) => v === original[k]),
            "还原",
          );
        });
        const ctx = document.querySelector("canvas").getContext("2d");
        const cx = 150 + (index % 5) * 300,
          cy = 240 + Math.floor(index / 5) * 260;
        const s = Math.min(270 / w, 194 / h);
        ctx.drawImage(img, cx - (w * s) / 2, cy - (h * s) / 2, w * s, h * s);
        ctx.fillStyle = "#163936";
        ctx.font = "bold 20px serif";
        ctx.textAlign = "center";
        ctx.fillText(
          String(index + 1).padStart(2, "0") + "  " + art.title,
          cx,
          cy + 129,
          277,
        );
      },
      { src, index, art },
    );
  }
  writeFileSync(
    "docs/gallery.jpg",
    Buffer.from(
      (
        await page.evaluate(() =>
          document.querySelector("canvas").toDataURL("image/jpeg", 0.91),
        )
      ).split(",")[1],
      "base64",
    ),
  );
  console.log("Verified all art regions");
} finally {
  await browser.close();
}
