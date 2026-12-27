// Compare the local cloth check across all five encodings of each source.
// The role judgement belongs to the source response. Freeze it first.
// Only verify any lower-garment receipt on the true, matching source.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { visual, decide } from "./fixtures.mjs";
import { read, fingerprint } from "../portrait/cache.mjs";
import { readFileSync } from "node:fs";
import { root, write } from "../selection/capture.mjs";
import { fixture, mode, rounds, restoreTen } from "./ten.mjs";
import { screenPixels, summarizePixels } from "./resolution.mjs";

const { modes, rounds: locked } = fixture("resolution");
assert.deepEqual(rounds, locked);
assert.deepEqual([...new Set(rounds.map(mode))], modes);
assert(process.argv[2], "请提供十幅原图 ZIP");
const dir = join(root, "web/screening/ten");
const pageHash = fingerprint(readFileSync(join(root, "web/丹青工坊.html")));
const wanted = new Set(
  fixture("protocol")
    .entries.filter((t) => t.accept.length)
    .map((t) => t.id),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const restore = await restoreTen(browser, process.argv[2]).finally(() =>
  browser.close(),
);
const byId = new Map();
for (const view of modes) {
  const n = rounds.find((t) => mode(t) === view);
  for (const image of restore(n).images) {
    if (!byId.has(image.id)) byId.set(image.id, {});
    const views = byId.get(image.id);
    assert(!views[view]);
    views[view] = image;
  }
}
assert.equal(byId.size, 10);
const rows = [];
for (const n of rounds) {
  const input = restore(n);
  const original = mode(n);
  const recorded = read(join(dir, "run" + n + "-screening.json")).items;
  const meta = read(join(dir, "run" + n + ".json"));
  assert(meta.portable && meta.pageHash === pageHash);
  assert.equal(recorded.length, byId.size);
  for (const image of visual(input.images, input.responses)) {
    const { id, file, scene } = image;
    const { keep, eligible, reason } = decide(image);
    assert.deepEqual(
      { keep, eligible, reason },
      recorded.find((t) => t.source === file)?.selection,
      "与原工坊去留不一致 " + n + " " + id,
    );
    const screens = screenPixels(image, byId.get(id), original);
    // The local check precedes the optional structure judgement. That
    // judgement can only reject or relabel an already eligible garment.
    for (const i of eligible) assert(screens[original].eligible.includes(i));
    if (!image.construction)
      assert.deepEqual(eligible, screens[original].eligible);
    const clothes = scene.regions.map(({ label, tone, owner }) => ({
      label,
      tone,
      owner,
    }));
    rows.push({
      n,
      id,
      original,
      clothes,
      screens,
      afterLower: eligible,
      wanted: wanted.has(id),
    });
  }
  console.log(
    n,
    original,
    "原档一致",
    byId.size,
    "清晰度对照",
    byId.size * (modes.length - 1),
  );
}
const summary = summarizePixels(rows, modes);
assert.equal(summary.observations, 280);
assert.equal(summary.controls, 1120);
write(join(dir, "resolution.json"), { summary, rows });
console.log(
  "初筛漏选",
  summary.missed,
  "仅换原图底图后恢复",
  summary.recoveries,
);
console.log(
  "原图观察换压缩图漏选",
  summary.losses.length,
  "/",
  summary.baseChecks,
);
console.log(
  "去留变化",
  summary.changed,
  "入选衣物变化",
  summary.shifts.length,
  "/",
  summary.controls,
);
