// Estimate selective rechecks without promoting skips or making API calls.
// The expected answers are used after planning only, to score the list.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { read, fingerprint } from "../portrait/cache.mjs";
import { readFileSync } from "node:fs";
import { root, write } from "../selection/capture.mjs";
import { batch, brief, visual, decide } from "./fixtures.mjs";
import { fixture, restoreTen, rounds } from "./ten.mjs";
import { applyDecisions } from "./decision.ts";
import { reviewPlan } from "./review-plan.mjs";
import { planExport } from "./plan-export.mjs";

const dir = join(root, "web/screening");
const pageHash = fingerprint(readFileSync(join(root, "web/丹青工坊.html")));
function replay(n, { images, responses }) {
  const prefix = join(dir, n >= 10 ? "ten" : "browser", "run" + n);
  const items = read(prefix + "-screening.json").items;
  const meta = read(prefix + ".json");
  assert(meta.portable && meta.pageHash === pageHash);
  assert.equal(items.length, images.length);
  const index = new Map(items.map((t) => [t.source, t]));
  assert.equal(index.size, items.length);
  const skipped = images.filter((t) => index.get(t.file)?.state === "skipped");
  assert.equal(skipped.length, meta.skipped);
  const review = [];
  for (const image of visual(skipped, responses)) {
    const { id, file, scene } = image;
    const { checks, keep, eligible, reason } = decide(image);
    const selection = { keep, eligible, reason };
    assert.deepEqual(selection, index.get(file).selection);
    const plan = reviewPlan({
      people: scene.people,
      garments: applyDecisions(scene, checks),
      selection,
    });
    if (plan) review.push({ n, id, ...plan });
  }
  console.log(
    n,
    "跳过",
    skipped.length,
    "可再看",
    review.map((t) => t.id),
  );
  return { n, total: items.length, skipped: skipped.length, review };
}

assert(process.argv[2], "请提供十幅原图 ZIP");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const restore = await restoreTen(browser, process.argv[2]).finally(() =>
  browser.close(),
);
const ten = rounds.map((n) => replay(n, restore(n)));
const old = [1, 2, 3, 4, 6].map((n) => replay(n, batch(n)));
const six = planExport(readFileSync(join(dir, "browser/six-all.zip")));
const planned = ten.flatMap((r) => r.review);
const expected = fixture("protocol")
  .entries.filter((t) => t.accept.length)
  .map((t) => t.id);
const outcomes = read(join(dir, "ten/results.json")).history;
const keys = planned.map((t) => t.n + "/" + t.id);
const misses = outcomes.flatMap((t) => t.misses.map((id) => t.n + "/" + id));
const knownNegatives = new Set([
  ...Object.keys(brief.avoid),
  ...Object.keys(brief.userSkip),
]);
const oldReview = old.flatMap((t) => t.review);
const summary = {
  skipped: ten.reduce((s, r) => s + r.skipped, 0),
  listed: keys.length,
  missed: misses.filter((key) => !keys.includes(key)),
  extra: planned.filter((t) => !expected.includes(t.id)),
  oldSkipped: old.reduce((s, r) => s + r.skipped, 0),
  older: oldReview.map((t) => t.id),
  negative: oldReview.filter((t) => knownNegatives.has(t.id)),
};
write(join(dir, "ten/review-plan.json"), { ten, old, six, summary });
console.log("离线建议，未发起复核", summary);
assert.deepEqual(summary.missed, []);
assert.deepEqual(summary.extra, []);
assert.deepEqual(summary.negative, []);
assert.deepEqual(six, { skipped: 4, suggestions: [] });
assert.equal(keys.length, misses.length);
