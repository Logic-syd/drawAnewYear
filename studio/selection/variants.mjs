// Supplementary stress tests. These never enter the 45-work denominator
// and are never substituted for any missing answer.
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { zipSync } from "fflate";
import { chromium } from "playwright-core";
import { gallery } from "../../src/gallery.ts";
import { dataset, fingerprint } from "../portrait/cache.mjs";
import { sceneRequest } from "../vision.mjs";
import { sources } from "../understanding/inputs.mjs";
import { png } from "./png.mjs";
import { root } from "./capture.mjs";

export const group = [
  "guoguo",
  "luoshen",
  "bunian",
  "wenji",
  "yeyan",
  "astana",
];
export const controls = ["2", "4", "8", "17"];
const assets = [...group, ...controls];
const dir = new URL("../../tests/selection/variants/", import.meta.url);
export function variants(previewOnly = false) {
  const cases = dataset(previewOnly, dir, sceneRequest);
  assert.deepEqual(
    cases.map((s) => s.id),
    [...sources("all", true).map((s) => s.id), ...assets.map((id) => "G" + id)],
  );
  assert.equal(new Set(cases.map((s) => s.preview)).size, cases.length);
  return cases;
}

async function makeInputs() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    const images = sources("all").map((s) => ({
      id: s.id,
      title: s.title,
      file: s.file,
      split: "720",
      data: png(s.src),
    }));
    for (const id of assets)
      images.push({
        id: "G" + id,
        title: gallery.find((g) => g.id === id).title,
        file: id + ".jpg",
        split: controls.includes(id) ? "control" : "gallery",
        data: readFileSync(join(root, "assets/art", id + ".jpg")),
      });
    const manifest = [],
      files = {};
    for (const { data, ...info } of images) {
      const { size, pixels, preview } = await page.evaluate(
        async ({ encoded, resize }) => {
          const blob = (data) =>
            new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]);
          const out = (bytes) => {
            let s = "";
            for (let i = 0; i < bytes.length; i += 32768)
              s += String.fromCharCode(...bytes.subarray(i, i + 32768));
            return btoa(s);
          };
          const draw = (img, w, h) => {
            const c = new OffscreenCanvas(w, h),
              ctx = c.getContext("2d", { willReadFrequently: true });
            ctx.fillStyle = "white";
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            return ctx;
          };
          let im = await createImageBitmap(blob(encoded));
          const k = resize
            ? Math.min(1, 720 / Math.max(im.width, im.height))
            : 1;
          const w = Math.round(k * im.width),
            h = Math.round(k * im.height);
          if (resize) {
            const temp = draw(im, w, h);
            im.close();
            im = await createImageBitmap(
              await temp.canvas.convertToBlob({
                type: "image/jpeg",
                quality: 0.78,
              }),
            );
          }
          const src = draw(im, w, h);
          im.close();
          const thumb = new OffscreenCanvas(w, h);
          thumb.getContext("2d").drawImage(src.canvas, 0, 0);
          const jpeg = await thumb.convertToBlob({
            type: "image/jpeg",
            quality: 0.9,
          });
          return {
            size: [w, h],
            pixels: out(src.getImageData(0, 0, w, h).data),
            preview: out(new Uint8Array(await jpeg.arrayBuffer())),
          };
        },
        { encoded: data.toString("base64"), resize: info.split === "720" },
      );
      const rgba = Buffer.from(pixels, "base64"),
        jpg = Buffer.from(preview, "base64");
      manifest.push({
        ...info,
        size,
        pixels: fingerprint(rgba),
        preview: fingerprint(jpg),
      });
      files[info.id + ".rgba"] = rgba;
      files[info.id + ".jpg"] = jpg;
    }
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      new URL("sources.json", dir),
      JSON.stringify(manifest, null, 2) + "\n",
    );
    writeFileSync(new URL("images.zip", dir), zipSync(files, { level: 3 }));
  } finally {
    await browser.close();
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await makeInputs();
