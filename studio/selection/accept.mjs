// Join reference grading, PNG read-back, freshly recorded visual verdicts
// and actual usage. A missing question always stays in the denominator.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { read, fingerprint } from "../portrait/cache.mjs";
import { sources } from "../understanding/inputs.mjs";
import { fileHash, frozen, out, root, series, write } from "./capture.mjs";
import { lab } from "../../src/core.ts";
import { frame } from "../visibility.ts";
import { settings } from "./evidence.mjs";
import { inputs, summarize } from "./audit.mjs";
import { sceneJobs, checkJobs } from "./jobs.mjs";
import { attach, receipts } from "./receipt.mjs";
import { controlJobs } from "./controls.mjs";
import { compareOrders } from "./comparison.mjs";
import { trials } from "./review.mjs";
import { variants } from "./variants.mjs";
import { extraDir, extraRules } from "./stress.mjs";

const { runs, selector, rules, judge, geometry } = inputs();
function checkDownload(folder, run) {
  const zip = join(folder, "analysis.zip"),
    check = read(join(folder, "check.json"));
  assert.equal(check.build, delivery.build);
  assert.equal(check.zip, run.zip);
  if (existsSync(zip)) assert.equal(check.zip, fileHash(zip));
  assert.equal(check.report, run.report);
  assert.equal(check.report, fileHash(join(folder, "report.html")));
  for (const key of ["primary", "alternates", "garments", "pictures"])
    assert.equal(check[key], run[key]);
  assert.equal(run.pixelVerified, run.primary + run.alternates);
  assert(
    run.hardware.length >= 5 &&
      run.hardware.every((r) => r.cards === run.pixelVerified),
  );
  return check;
}
frozen("stress");
frozen("controls");
frozen("recordings");
const report = read(join(out, "results.json"));
const delivery = read(join(out, "delivery.json"));
assert.deepEqual(
  report.series,
  runs.map((r) => r.hash),
);
assert(
  report.passed &&
    report.rules === rules &&
    report.judge === judge &&
    report.selector === selector,
);
assert(delivery.passed && delivery.version === settings.version);
assert.equal(delivery.build, fileHash(join(root, "web/丹青工坊.html")));
assert.deepEqual(delivery.deckHashes, geometry.deckHashes);
const audited = runs.map((r, i) => {
  const result = read(join(series(i + 1), "results.json"));
  assert.equal(result.hash, r.hash);
  assert.deepEqual(result.stats, report.stats[i]);
  for (const [j, row] of result.rows.entries()) {
    const orig = r.rows[j];
    for (const field of [
      "id",
      "size",
      "regions",
      "people",
      "frames",
      "primary",
      "previous",
      "verification",
    ])
      assert.deepEqual(orig[field], row[field]);
    assert.deepEqual(
      orig.items,
      row.items.map(({ notes, target, earlyBest, shortestTap, ...p }) => p),
    );
  }
  return result;
});
const summary = summarize(audited);
for (const [field, value] of Object.entries(summary))
  assert.deepEqual(report[field], value);

const images = sources("all"),
  log = receipts(),
  blocks = [];
const requests = log.verify([...sceneJobs(images), ...checkJobs(images)]);
assert(requests.every((r) => r.answer));
const blind = audited.map(({ rows, run: n, stats }, i) => {
  const folder = join(series(n), "browser");
  const check = checkDownload(folder, delivery.rounds[i]);
  if (n === 3)
    assert.deepEqual(
      check.requests.map((r) => r.hash).sort(),
      requests.map((r) => r.hash).sort(),
    );
  const palette = read(join(folder, "palette.json"));
  assert.equal(palette.length, stats.primary);
  const manifest = read(join(folder, "manifest.json"));
  const actual = rows.map((r, j) => {
    assert.equal(r.file, manifest[j].source);
    const items = palette
      .filter((p) => p.folder === manifest[j].folder)
      .map((p) => ({ ...p, primary: true }));
    assert.equal(items.length, Number(r.primary !== undefined));
    return { id: r.id, items };
  });
  const jobs = trials(actual, images, "review-" + n);
  const answers = log.verify(jobs);
  const after = attach(rows, answers);
  const prior = attach(
    rows,
    log.verify(trials(rows, images, "baseline-" + n, true)),
    true,
  );
  if (
    after.answered !== stats.primary ||
    after.accepted / rows.length < settings.minimums.reviewAcceptedFraction
  )
    blocks.push("第 " + n + " 轮独立视觉审查不足");
  if (prior.answered !== rows.filter((r) => r.previous).length)
    blocks.push("第 " + n + " 轮旧版对照不完整");
  return { prior, after };
});
const positive = blind.reduce((n, x) => n + x.after.answered, 0);
if (positive < settings.minimums.minVotes) blocks.push("审查有效答复不足");
const controls = {};
for (const [batch, metric] of [
  ["control-color", "baseColor"],
  ["control-position", "onCloth"],
]) {
  const replies = log.verify(controlJobs(batch, images));
  const caught = replies.filter((v) => v.answer?.[metric] === false).length;
  const total = replies.length;
  controls[batch] = {
    caught,
    total,
    missed: replies
      .filter((v) => v.answer?.[metric] !== false)
      .map((v) => v.id),
  };
  if (total !== extraRules.controlCount || caught < extraRules.minCaught)
    blocks.push(batch + " 负对照未过");
}
const extra = variants();
const input = read(join(extraDir, "candidates.json"));
const stress = read(join(extraDir, "results.json"));
assert.equal(stress.hash, fileHash(join(extraDir, "candidates.json")));
assert.equal(stress.selector, selector);
const checked = log.verify([
  ...sceneJobs(extra, "variants"),
  ...checkJobs(extra, "variants", "variants-verify"),
]);
for (const r of checked) if (r.error) blocks.push("附加测试响应异常 " + r.id);
const supplement = read(join(extraDir, "delivery.json"));
assert(
  supplement.passed &&
    supplement.hash === stress.hash &&
    supplement.build === delivery.build,
);
const exportCheck = checkDownload(join(extraDir, "browser"), supplement.round);
assert.equal(exportCheck.pictures, extra.length);
assert.deepEqual(
  exportCheck.requests.map((r) => r.hash).sort(),
  checked.map((r) => r.hash).sort(),
);
const more = attach(
  input.rows,
  log.verify(trials(input.rows, extra, "variants-review")),
);
assert.equal(more.answered, supplement.round.primary);
assert.deepEqual(
  stress.compressed.concat(stress.additional).map((r) => r.id),
  input.rows.map((r) => r.id),
);
const challenge = {
  stats: stress.stats,
  delivery: supplement.round,
  other: stress.additional.map((r) => ({
    id: r.id,
    title: r.title,
    split: r.split,
    people: r.people.length,
    largestCandidate: Math.max(0, ...r.items.map((t) => t.garment.pixels)),
    minimumArea: 2 * frame.radius ** 2,
    prompt: r.items.find((p) => p.primary)?.frame.prompt,
    error: r.error,
    usable: r.items.filter((p) => p.usable).length,
  })),
  blind: more,
};
blocks.push(...stress.blockers);
const comparison = compareOrders(log, images);
assert.equal(comparison.all.total, 44);
assert.equal(comparison.same.total, 1);
if (comparison.all.error) blocks.push("全画互换对照记录不完整");
const budget = log.finish();
const common = audited[0].rows.map((r, i) => {
  const old = audited.slice(0, 2).map((run) => run.rows[i]);
  const all = audited.map((run) => run.rows[i]);
  const vision = blind.map((r) => r.after.list[i]);
  return {
    id: r.id,
    prior: old.every((q) => q.prior.first),
    paired: old.every((q) => q.first),
    trio: all.every((q) => q.representative),
    reviewed: vision.every((q) => q.pass),
    joint: all.every((q) => q.representative) && vision.every((q) => q.pass),
  };
});
// Secondary descriptive check only. Per-run success can allow two different
// approved garments or a noticeably different shade on the same garment.
function stability(old) {
  const cases = audited[0].rows.map((r, i) => {
    const rows = audited.map((run) => run.rows[i]);
    const grades = rows.map((t) => (old ? t.prior : t.selected));
    if (!grades.every((s) => s.representative))
      return { id: r.id, qualified: false };
    const same = grades.every((t) => t.reference === grades[0].reference);
    const colors = rows.map((t) =>
      old ? t.previous.color : t.items.find((p) => p.primary).color,
    );
    const points = colors.map(lab);
    const maxDelta = Math.max(
      ...points.flatMap((p) =>
        points.map((q) => Math.hypot(...p.map((c, j) => c - q[j]))),
      ),
    );
    return {
      id: r.id,
      qualified: true,
      colors,
      same,
      maxDelta,
      close: same && maxDelta <= settings.evidence.radius,
    };
  });
  return {
    qualified: cases.filter((t) => t.qualified).length,
    matched: cases.filter((t) => t.same).length,
    close: cases.filter((t) => t.close).length,
    cases,
  };
}
const result = {
  stability: { prior: stability(true), current: stability(false) },
  version: report.version,
  build: delivery.build,
  selector,
  judge,
  budget,
  report,
  delivery,
  blind,
  controls,
  challenge,
  comparison,
  common,
  blocks,
  passed: !blocks.length,
};
write(join(out, "acceptance.json"), result);
console.table(
  blind.map(({ prior, after }) => ({
    prior: prior.accepted,
    accepted: after.accepted,
    answered: after.answered,
    total: after.total,
  })),
);
console.log(
  "独立审查负对照",
  controls,
  "三轮均通过位置、原色与盲审",
  common.filter((r) => r.joint).length,
);
console.log(
  "调用",
  budget.calls,
  "估算 USD",
  budget.estimate,
  result.passed ? "验收通过" : blocks,
);
if (!result.passed) process.exitCode = 1;
