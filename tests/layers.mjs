import { build } from "esbuild";
import { chromium } from "playwright-core";
import { readFileSync, writeFileSync } from "node:fs";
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
  const { url, counts, overlap } = await page.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      function context(w, h) {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        return canvas.getContext("2d", { willReadFrequently: true });
      }
      const c = context(600, 1121),
        sheet = context(1310, 606);
      const draw = painting.portrait(c, img);
      const read = () =>
        new Uint32Array(c.getImageData(0, 0, 600, 1121).data.buffer);
      const names = [
        "原画局部",
        "一 · 外衣",
        "二 · 裙摆",
        "三 · 妆匣",
        "三层合成",
      ];
      const colors = ["#B33123", "#547C71", "#D79C36"];
      const changed = new Set(),
        counts = [];
      let overlap = 0;
      sheet.fillStyle = "#F8EFDC";
      sheet.fillRect(0, 0, 1310, 606);
      sheet.textAlign = "center";
      sheet.fillStyle = "#4D3524";
      sheet.font = 'bold 30px "Noto Serif CJK SC",serif';
      sheet.fillText("画个中国年   ·   裘装对镜", 655, 50);
      draw(null);
      const base = read();
      for (let n = 0; n < 5; n++) {
        const x = 25 + n * 254;
        if (n > 0) draw(colors.map((hex, j) => (n === j + 1 ? null : hex)));
        sheet.drawImage(c.canvas, 86, 228, 461, 845, x, 80, 243, 445);
        sheet.font = 'bold 21px "Noto Serif CJK SC",serif';
        sheet.fillText(names[n], x + 121, 568);
      }
      const fills = colors.map(() => null);
      draw(fills);
      const blank = read();
      for (let j = 0; j < 3; j++) {
        draw(fills.map((v, k) => (k === j ? colors[j] : v)));
        const pixels = read();
        let count = 0,
          white = 0;
        for (let i = 0; i < blank.length; i++)
          if (blank[i] !== pixels[i]) {
            if (
              (blank[i] & 255) >= 248 &&
              ((blank[i] >>> 8) & 255) >= 248 &&
              ((blank[i] >>> 16) & 255) >= 248
            )
              white++;
            if (changed.has(i)) overlap++;
            changed.add(i);
            count++;
          }
        if (white / count < 0.8)
          throw Error("Low white coverage: " + j + " " + white / count);
        counts.push(count);
      }
      draw(null);
      const readBack = read();
      if (!base.every((v, i) => v === readBack[i]))
        throw Error("restore failed");
      return { url: sheet.canvas.toDataURL(), counts, overlap };
    },
    "data:image/jpeg;base64," +
      readFileSync("assets/mirror.jpg").toString("base64"),
  );
  console.log({ counts, overlap });
  assert(counts.every((n) => n > 8000));
  assert.equal(overlap, 0);
  writeFileSync("docs/layers.png", Buffer.from(url.split(",")[1], "base64"));
} finally {
  await browser.close();
}
