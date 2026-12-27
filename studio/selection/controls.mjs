// Calibrate the paid visual judge on intentionally WRONG examples.
// These proofs have a different batch name. No production photo or trial
// changes, including in memory. The prompt and encoding are identical.
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
import { lab } from "../../src/core.ts";
import { hex } from "../analyze.ts";
import { read } from "../portrait/cache.mjs";
import { sources } from "../understanding/inputs.mjs";
import { screens, ringMargin } from "../framing/metrics.mjs";
import { series, frozen } from "./capture.mjs";
import { question, parseVerdict } from "./review.mjs";
import { png } from "./png.mjs";

function replaceStrip(body, color) {
  const job = JSON.parse(body);
  const image = job.messages[0].content[1].image_url;
  const file = Buffer.from(image.url.split(",")[1], "base64");
  // Read only the single, filter-0 IDAT made by our test sheet encoder.
  assert.equal(file.subarray(37, 41).toString(), "IDAT");
  const width = file.readUInt32BE(16),
    height = file.readUInt32BE(20);
  assert(width <= 960 && height <= 960);
  const stride = width * 4;
  const bytes = inflateSync(file.subarray(41, 41 + file.readUInt32BE(33)), {
    maxOutputLength: (stride + 1) * height,
  });
  const data = Buffer.alloc(stride * height);
  assert.equal(bytes.length, (stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const start = (stride + 1) * y;
    assert.equal(bytes[start], 0);
    data.set(bytes.subarray(start + 1, start + stride + 1), y * stride);
  }
  for (let y = height - 44; y < height - 8; y++)
    for (let x = 12; x < width - 12; x++)
      data.set(Buffer.from(color.slice(1), "hex"), 4 * (x + y * width));
  image.url =
    "data:image/png;base64," + png({ width, height, data }).toString("base64");
  return JSON.stringify(job);
}
export function controlJobs(batch, images = sources("all")) {
  assert(["control-color", "control-position"].includes(batch));
  frozen("judge");
  const result = read(join(series(1), "results.json"));
  assert.equal(result.selector, frozen("selector"));
  const colors = result.rows.flatMap((r) =>
    r.items.filter((p) => p.primary).map((p) => p.color),
  );
  return result.rows.flatMap((r, i) => {
    const { id, src, size } = images[i];
    assert.equal(r.id, id);
    const p = r.items.find((p) => p.primary);
    if (!p || !r.first) return [];
    let body;
    if (batch === "control-position") {
      const { face } = r.ref.people[r.ref.targets[p.target].person];
      const sample = face.map((v, j) => Math.floor((v * size[j]) / 1000));
      if (
        screens.some(
          (screen) => ringMargin(size, p.frame.focus, sample, screen) < 10,
        )
      )
        return [];
      const color = hex(src.data, 4 * (sample[0] + sample[1] * src.width));
      // Only move the white ring to the face, preserving the original swatch.
      body = replaceStrip(question(src, { ...p, sample, color }), p.color);
    } else {
      // Keep the correct ring and swap the bottom strip for the most distant
      // genuine textile in this series. Exclude barely distinguishable swaps.
      const v = lab(p.color);
      const distance = (c) => Math.hypot(...lab(c).map((w, j) => v[j] - w));
      const [color] = colors.slice().sort((a, b) => distance(b) - distance(a));
      assert(distance(color) > 0.22);
      body = replaceStrip(question(src, p), color);
    }
    return [{ id, batch, body, validate: parseVerdict }];
  });
}
