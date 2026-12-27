// Check the drawing code, not just the coordinates written into a ZIP.
// Nothing here registers an order in the game or uses a vision service.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { unzipSync, strFromU8 } from "fflate";
import { root, write } from "../selection/capture.mjs";
import { fingerprint, read } from "../portrait/cache.mjs";
import { measure, protocol, screen } from "../framing/metrics.mjs";
import { fixture } from "./ten.mjs";

const dir = join(root, "web/screening/ten");
const zip = readFileSync(join(dir, "run10-ready.zip"));
const metadata = read(join(dir, "run10.json"));
assert.equal(metadata.readyZip, fingerprint(zip));
assert.equal(
  metadata.pageHash,
  fingerprint(readFileSync(join(root, "web/丹青工坊.html"))),
);
assert(metadata.portable);
const content = unzipSync(zip);
const palette = JSON.parse(strFromU8(content["palette.json"]));
assert.equal(palette.length, 8);
const { sources, images } = fixture("images");
const result = [];
const bundle = await build({
  entryPoints: [join(root, "src/cloak.ts")],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  globalName: "game",
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
// Canvas getTransform() serializes float32 coordinates in Chromium.
// Allow one ten-thousandth of a CSS pixel when comparing with JS doubles.
const same = (a, b, tolerance = 0.0001) =>
  assert(
    Number.isFinite(a) && Math.abs(a - b) <= tolerance,
    `${a} 与预期 ${b} 不符`,
  );
try {
  const page = await browser.newPage({ offline: true });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const p of palette) {
    const { id } = sources.find((t) => t.file === p.source);
    const { size } = images.find((t) => t.id === id && t.mode === "base");
    const { garment: g, frame: f, sample } = p;
    const full = measure(size, [0, 0, ...size], g.polygons, g.wearer.face);
    const crop = measure(size, f.focus, g.polygons, g.wearer.face);
    const [, , w, h] = f.focus;
    const original = full.fraction * 100,
      focused = crop.fraction * 100;
    same(crop.retained, 1);
    assert(crop.pass);
    same(focused, f.areaPercent, 0.00501);
    // Only the denominator should change with the crop. Screening also
    // excludes disputed pixels at the overlap of two wearers. Keep that
    // more conservative value separate from the visible outline.
    same(original, (focused * w * h) / (size[0] * size[1]));
    const owned = 100 * g.screening.metrics.original;
    assert(owned <= original + 0.00501, id + " 归属面积超出轮廓");
    const [x, y] = f.localSample;
    assert.deepEqual([x + f.focus[0], y + f.focus[1]], sample);
    const src =
      "data:image/png;base64," +
      Buffer.from(content[f.file]).toString("base64");
    const draw = await page.evaluate(
      async ({ src, x, y, phones, cue }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const w = img.naturalWidth,
          h = img.naturalHeight;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(img, 0, 0);
        const color =
          "#" +
          Array.from(ctx.getImageData(x, y, 1, 1).data)
            .slice(0, 3)
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("")
            .toUpperCase();
        // The right-hand piece is only a placeholder. Inspect the left scroll.
        const lesson = {
          id: "cloak",
          focus: [0, 0, w, h],
          parts: [{ name: "试验衣料", x, y }],
        };
        const devices = phones.map(([width, height]) => {
          const c = document.createElement("canvas");
          c.width = width;
          c.height = height;
          const pen = c.getContext("2d");
          const project = (x, y) => {
            const t = pen.getTransform();
            const point = t.transformPoint(new DOMPoint(x, y));
            return [point.x, point.y];
          };
          let picture;
          const rings = [];
          const draw = pen.drawImage.bind(pen),
            arc = pen.arc.bind(pen),
            stroke = pen.stroke.bind(pen);
          let pending;
          pen.drawImage = (image, ...args) => {
            if (image === img) {
              const [sx, sy, sw, sh, u, v, dw, dh] = args;
              const [l, t] = project(u, v);
              const [r, b] = project(u + dw, v + dh);
              picture = {
                source: [sx, sy, sw, sh],
                left: l,
                top: t,
                width: r - l,
                height: b - t,
              };
            }
            return draw(image, ...args);
          };
          pen.arc = (u, v, r, ...args) => {
            if (picture && rings.length < 2)
              pending = {
                center: project(u, v),
                radius: r * pen.getTransform().a,
              };
            return arc(u, v, r, ...args);
          };
          pen.stroke = (...args) => {
            if (pending) {
              rings.push({
                ...pending,
                stroke: pen.lineWidth * pen.getTransform().a,
                ink: pen.strokeStyle,
              });
              pending = null;
            }
            return stroke(...args);
          };
          // Same portrait placement as src/ui.ts. The independent oracle
          // below uses the frozen phone geometry from the framing tests.
          const k = Math.min((width - 36) / 350, (height - 12) / 790, 1.17);
          const box = Math.min(height - 519 * k, 420 * k);
          window.game.displayOrder(
            pen,
            img,
            lesson,
            width / 2 - 175 * k,
            (height - box - 519 * k) / 2 + 64 * k,
            350 * k,
            box,
            null,
            cue,
          );
          return { picture, rings };
        });
        return { color, w, h, devices };
      },
      { src, x, y, phones: protocol.phones, cue: f.prompt },
    );
    assert.equal(draw.color, p.color);
    assert.deepEqual([draw.w, draw.h], [w, h]);
    const screens = draw.devices.map(({ picture, rings }, index) => {
      const [width, height] = protocol.phones[index];
      const box = screen(width, height);
      const { k } = box;
      const zoom = Math.min(box.w / w, box.h / h);
      const W = w * zoom * k,
        H = h * zoom * k;
      assert.deepEqual(picture.source, [0, 0, w, h]);
      same(picture.width, W);
      same(picture.height, H);
      assert(
        picture.left >= 0 &&
          picture.top >= 0 &&
          picture.left + W <= width &&
          picture.top + H <= height,
      );
      assert.equal(rings.length, 2);
      for (const [i, t] of rings.entries()) {
        same(t.radius, 8 * k);
        same(t.stroke, k * (i === 0 ? 3 : 1.65));
        same(t.center[0] - picture.left, (x + 0.5) * zoom * k);
        same(t.center[1] - picture.top, (y + 0.5) * zoom * k);
      }
      assert.equal(rings[1].ink, "#fffdf1");
      const [a, b] = rings[0].center;
      const margin =
        Math.min(
          a - picture.left,
          b - picture.top,
          picture.left + W - a,
          picture.top + H - b,
        ) / k;
      assert(margin >= protocol.minimums.markerMargin);
      const pixels = (W * H * crop.fraction) / k ** 2;
      assert(pixels >= protocol.minimums.designPixels);
      // Treat the darker outer stroke as opaque, entirely within the
      // garment. Bound geometric coverage, not antialiasing or perception.
      const annulus = 2 * Math.PI * rings[0].radius * rings[0].stroke;
      const uncovered = 1 - annulus / (W * H * crop.fraction);
      assert(uncovered >= 0.75, id + " 白圈覆盖过多");
      return { width, height, k, W, H, margin, pixels, uncovered };
    });
    same(Math.min(...screens.map((s) => s.pixels)), crop.pixels);
    result.push({ id, original, owned, focused, screens });
  }
} finally {
  await browser.close();
}
assert.equal(new Set(result.map((t) => t.id)).size, palette.length);
const all = result.flatMap((t) => t.screens);
const minimum = Math.min(...all.map((t) => t.uncovered));
console.log(
  "实际画卷绘制",
  all.length,
  "次，白圈外加内圈净空的衣料面积下限",
  100 * minimum,
  "%",
);
write(join(dir, "phone.json"), { zip: metadata.readyZip, minimum, result });
