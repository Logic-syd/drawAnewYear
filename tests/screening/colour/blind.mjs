// Feed a whole 1.3 export to the same independent game renderer, keeping
// exclusions in the denominator. No identification API or prompt answers.
import assert from "node:assert/strict";
import { readFileSync as read, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { chromium } from "playwright-core";
import { lab } from "../../../src/core.ts";
import { installOrderReader } from "./oracle.mjs";
import { replayWeb } from "./replay.mjs";
import { recommended } from "../../../studio/fabric/select.ts";

const protocol = JSON.parse(read(new URL("protocol.json", import.meta.url)));
assert(process.argv[2], "请提供丹青工坊 1.3 整批导出的 ZIP");
let total = 0;
const files = unzipSync(read(process.argv[2]), {
  filter: ({ name, originalSize }) => {
    if (
      !/^(?:ready\.json|palette\.json|screening\.json|\d+\/(?:image|frames\/\d+)\.png)$/.test(
        name,
      )
    )
      return false;
    total += originalSize;
    assert(total <= 512 * 1024 * 1024, "请分批验收");
    return true;
  },
});
const json = (name) => JSON.parse(strFromU8(files[name]));
const { version, items, counts } = json("screening.json"),
  palette = json("palette.json");
assert.equal(version, "1.3");
assert.deepEqual(palette.filter(recommended), json("ready.json"));
for (const [state, n] of Object.entries(counts))
  assert.equal(items.filter((a) => a.state === state).length, n);
assert.equal(
  items.length,
  Object.values(counts).reduce((a, b) => a + b, 0),
);
const fingerprint = (b) => createHash("sha256").update(b).digest("hex");
const cases = items.map(({ folder, state }) => ({
  folder,
  state,
  sha256: files[folder + "/image.png"]
    ? fingerprint(files[folder + "/image.png"])
    : null,
}));
const distance = (a, b) =>
  Math.hypot(...lab(a).map((v, i) => v - lab(b)[i])) * 100;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const results = [],
  picks = [];
try {
  const page = await browser.newPage({ offline: true });
  await installOrderReader(page);
  for (const p of palette) {
    const { folder, frame, color } = p;
    assert.equal(
      cases.find((a) => a.folder === folder)?.state,
      recommended(p) ? "ready" : "held",
    );
    assert.match(frame.file, /^\d+\/(image|frames\/\d+)\.png$/);
    assert(frame.file.startsWith(folder + "/"));
    const png = Buffer.from(files[frame.file]).toString("base64");
    const full = Buffer.from(files[folder + "/image.png"]).toString("base64");
    const [x, y] = frame.localSample,
      [, , w, h] = frame.focus;
    const pixels = await page.evaluate(
      async ([png, x, y, w, h, color, sizes, full, sample]) => {
        const image = new Image();
        image.src = "data:image/png;base64," + png;
        await image.decode();
        if (image.width !== w || image.height !== h)
          throw Error("取景与导出文件不符");
        const c = document.createElement("canvas").getContext("2d");
        c.canvas.width = 1;
        c.canvas.height = 1;
        c.drawImage(image, -x, -y);
        const centre = Array.from(c.getImageData(0, 0, 1, 1).data);
        const src = new Image();
        src.src = "data:image/png;base64," + full;
        await src.decode();
        c.clearRect(0, 0, 1, 1);
        c.drawImage(src, -sample[0], -sample[1]);
        const original = Array.from(c.getImageData(0, 0, 1, 1).data);
        const art = {
          piece: "jacket",
          focus: [0, 0, w, h],
          parts: [{ x, y, r: 20, color, name: "题图" }],
        };
        return {
          ...window.readOrder(art, image, sizes),
          centre,
          original,
          width: src.width,
          height: src.height,
        };
      },
      [png, x, y, w, h, color, protocol.screens, full, p.sample],
    );
    assert.equal(
      "#" +
        Buffer.from(pixels.centre.slice(0, 3)).toString("hex").toUpperCase(),
      color,
    );
    assert.deepEqual(
      pixels.original,
      pixels.centre,
      "裁片与工坊底图的标注像素不同",
    );
    picks.push({
      id: folder,
      p,
      src: {
        width: pixels.width,
        height: pixels.height,
        pixel: Uint8ClampedArray.from(pixels.original),
      },
    });
    const near = distance(color, pixels.local),
      screens = pixels.rings.map((v) => distance(color, v));
    results.push({
      id: folder,
      color,
      near,
      screens,
      review: Math.max(near, ...screens) >= protocol.reviewAt,
      studio: p.web.status,
    });
  }
} finally {
  await browser.close();
}
assert.equal(picks.length, counts.ready + counts.held);
const { results: receipts } = await replayWeb(picks);
const record = { counts, cases, results, receipts };
const key = fingerprint(
  JSON.stringify(
    cases
      .map((q) => q.sha256)
      .filter(Boolean)
      .sort(),
  ),
);
const dir = "web/screening/colour/blind";
mkdirSync(dir, { recursive: true });
const path = dir + "/" + key + ".json";
try {
  writeFileSync(path, JSON.stringify(record, null, 2), { flag: "wx" });
} catch (e) {
  if (e.code !== "EEXIST") throw e;
  console.log("同批底图已有首测记录，本次只复测");
}
console.log(
  counts,
  "白圈复核",
  results.filter((r) => r.review).map((r) => r.id),
  path,
);
