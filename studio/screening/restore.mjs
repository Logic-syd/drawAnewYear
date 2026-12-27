// Reconstruct the local, untracked six-work fixture using the original input
// ZIP. A different drawing, browser decoder or resize cannot silently replace
// the registered pixels. Never generate or alter the saved visual responses.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { zipSync, unzipSync } from "fflate";
import { chromium } from "playwright-core";
import { fingerprint, read } from "../portrait/cache.mjs";
import { validate } from "./fixtures.mjs";

validate();
const dir = new URL("../../tests/screening/", import.meta.url);
const [file, target = new URL("images.zip", dir)] = process.argv.slice(2);
if (!file) throw Error("请提供六幅原图 ZIP 的路径");
const bytes = readFileSync(file);
assert.equal(
  fingerprint(bytes),
  read(new URL("recordings.json", dir)).source,
  "需要原始六幅画压缩包",
);
const originals = unzipSync(bytes);
const output = {};
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  for (const s of read(new URL("sources.json", dir))) {
    const input = originals[s.file];
    assert.equal(fingerprint(input), s.sha256);
    const result = await page.evaluate(async (encoded) => {
      function encode(data) {
        let text = "";
        for (let i = 0; i < data.length; i += 32768)
          text += String.fromCharCode(...data.subarray(i, i + 32768));
        return btoa(text);
      }
      function fit(img, limit, previews = false) {
        const s = Math.min(1, limit / Math.max(img.width, img.height));
        const c = new OffscreenCanvas(
          Math.round(s * img.width),
          Math.round(s * img.height),
        );
        const ctx = c.getContext(
          "2d",
          previews ? {} : { willReadFrequently: true },
        );
        if (!previews) {
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, c.width, c.height);
        }
        ctx.drawImage(img, 0, 0, c.width, c.height);
        return ctx;
      }
      const jpeg = (ctx, quality) =>
        ctx.canvas.convertToBlob({ type: "image/jpeg", quality });
      const rgba = (ctx) =>
        encode(
          ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data,
        );
      const source = await createImageBitmap(
        new Blob([Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))], {
          type: "image/jpeg",
        }),
      );
      const base = fit(source, 1440);
      source.close();
      const scaled = async (size, quality) => {
        const image = await createImageBitmap(
          await jpeg(fit(base.canvas, size), quality),
        );
        const data = rgba(fit(image, size));
        image.close();
        return data;
      };
      const thumb = await jpeg(fit(base.canvas, 960, true), 0.9);
      return {
        base: rgba(base),
        preview: encode(new Uint8Array(await thumb.arrayBuffer())),
        medium: await scaled(1080, 0.84),
        small: await scaled(720, 0.78),
      };
    }, Buffer.from(input).toString("base64"));
    const add = (suffix, key, hash) => {
      const blob = Buffer.from(result[key], "base64");
      assert.equal(fingerprint(blob), hash, s.id + " " + key + " 像素不一致");
      output[s.id + suffix] = blob;
    };
    add(".rgba", "base", s.pixels);
    add(".jpg", "preview", s.preview);
    for (const name of ["medium", "small"])
      add("-" + name + ".rgba", name, s.versions[name].pixels);
  }
} finally {
  await browser.close();
}
assert.equal(Object.keys(output).length, 24);
writeFileSync(target, zipSync(output, { level: 1 }), { flag: "wx" });
console.log("已验证 18 份底图像素和 6 份识别缩略图，写入", String(target));
