// Run the frozen evaluator on every proposal. Never score only the ready set.
import assert from "node:assert/strict";
import { join } from "node:path";
import { read } from "../portrait/cache.mjs";
import { fileHash, root, write } from "../selection/capture.mjs";
import { auditRun, inspect } from "../selection/audit.mjs";
import { mark, settings } from "../selection/evidence.mjs";
import { references } from "../understanding/reference.mjs";
import { analyzeBatch } from "../strokeCheck.mjs";
import {
  imagesFor,
  runFor,
  orders,
  protocol,
  series,
  out,
  primary,
  lock,
} from "./protocol.mjs";

const selector = lock(),
  repeat = process.argv.includes("--repeat");
const { baseline, minimums: m } = protocol;
const truth = references();
const frames = read(join(root, "web/framing/results.json"));
assert(frames.passed && frames.combined.count === baseline.oldGeometry);
assert.equal(
  fileHash(join(root, "web/framing/results.json")),
  settings.framingSha256,
  "0.9 回归输出有变动",
);
const runs = (repeat ? [5] : orders).map(runFor);
const colors = [
  ...new Set(
    runs.flatMap((run) => run.rows.flatMap((r) => r.items.map((p) => p.color))),
  ),
];
console.log("独立验证", colors.length, "种原画色，穷举前六笔含长划的混合");
const proof = analyzeBatch(colors.map((color) => ({ id: color, color })));
write(join(repeat ? series(5) : out, "strokes.json"), proof);
const proofs = new Map(proof.results.map((p) => [p.color, p]));
const blockers = [];
const need = (ok, why) => {
  if (!ok) blockers.push(why);
};
let sources;
const results = runs.map((run) => {
  const n = run.run;
  const images = n < 4 ? (sources ??= imagesFor(n)) : imagesFor(n);
  const N = n === 5 ? protocol.unseenReplay.count : baseline.works;
  assert.equal(run.rows.length, images.length);
  assert.equal(run.rows.length, N + (n === 4 ? 10 : 0));
  const result = auditRun(
    { ...run, rows: run.rows.slice(0, N) },
    images,
    truth,
    proofs,
  );
  const { stats: s, rows } = result;
  result.hash = fileHash(join(series(n), "candidates.json"));
  for (const [i, r] of rows.entries()) {
    r.before = mark(images[i].src, r, r.baseline);
    const p = primary(r);
    assert.equal(r.ready, !!p && p.fabric?.reasons.length === 0);
    assert.equal(!!p, !!r.baseline);
    assert.equal(p?.garment.owner, r.baseline?.garment.owner);
  }
  const ids = (test) => rows.filter(test).map((r) => r.id);
  Object.assign(s, {
    total: N,
    before: ids((r) => r.before.representative).length,
    gains: ids((r) => !r.before.representative && r.representative),
    losses: ids((r) => r.before.representative && !r.representative),
    changed: ids((r) => r.changed),
    ready: ids((r) => r.ready).length,
    readyPass: ids((r) => r.ready && r.representative).length,
    readyMiss: ids((r) => r.ready && !r.representative),
    held: ids((r) => !r.ready),
    moved: rows.reduce(
      (x, r) => x + r.items.filter((p) => p.fabric?.original).length,
      0,
    ),
  });
  need(
    s.unsafe === m.safetyFailures &&
      s.solved === s.usable &&
      s.lowestScore >= 99 &&
      s.least >= 7 &&
      s.most <= 20 &&
      s.bestEarly < 99 &&
      s.minMargin >= 10,
    "第 " + n + " 轮导出安全检查未通过",
  );
  if (n !== 5) {
    assert.equal(s.before, baseline.representative[n - 1], "1.0 底色参照改变");
    assert.equal(s.primary, baseline.primary[n - 1]);
    need(
      s.representative >= m.representative[n - 1] &&
        s.primary >= m.primaryPerRun,
      "第 " + n + " 轮主衣物或底色不足",
    );
    need(s.ready >= m.eligiblePerRun, "第 " + n + " 轮推荐覆盖不足");
  }
  if (n === 4) {
    result.additional = run.rows.slice(N).map((r, i) => {
      const sample = images[i + N];
      assert.equal(r.id, sample.id);
      const notes = r.items.flatMap((p) =>
        inspect(sample.src, { ...r, persons: [] }, p, proofs.get(p.color)),
      );
      return { ...r, notes };
    });
    const controls = result.additional.filter((r) => r.split === "control"),
      gallery = result.additional.filter((r) => r.split === "gallery");
    assert.equal(controls.length, m.negativeControls);
    assert.equal(gallery.length, 6);
    need(
      controls.every((r) => !r.error && !r.items.some((p) => p.usable)),
      "无合适人物的对照图出题",
    );
    need(
      result.additional.filter((r) => r.notes.length || r.error).length ===
        m.gallerySafety,
      "附加画有不安全候选",
    );
  }
  result.passed = !blockers.length;
  write(join(series(n), "results.json"), result);
  if (result.safety.length) console.log(result.safety);
  return result;
});
const stats = results.map((r) => r.stats);
console.table(
  stats.map(
    ({
      total,
      before,
      primary,
      representative,
      ready,
      readyPass,
      usable,
      unsafe,
      moved,
    }) => ({
      total,
      before,
      primary,
      representative,
      ready,
      readyPass,
      usable,
      unsafe,
      moved,
    }),
  ),
);
const summary = {
  version: protocol.version,
  selector,
  stats,
  series: results.map((r) => r.hash),
  steps: { colors: colors.length, mixtures: proof.total, early: proof.early },
  blockers,
};
if (!repeat) {
  const first = results[0].rows;
  assert.equal(first.flatMap((r) => r.ref.targets).length, baseline.garments);
  assert.equal(
    first.flatMap((r) => r.ref.targets).filter((t) => t.main).length,
    baseline.primaryReferences,
  );
  const same = (n, fn) =>
    first
      .filter((r, i) =>
        results
          .slice(0, n)
          .every((t) => t.rows[i].id === r.id && fn(t.rows[i])),
      )
      .map((r) => r.id);
  const before = (n) => same(n, (r) => r.before.representative);
  const after = (n) => same(n, (r) => r.representative);
  assert.equal(before(3).length, baseline.originalIntersection);
  assert.equal(before(4).length, baseline.allIntersection);
  const original = after(3),
    all = after(4),
    paired = after(2);
  const lost = before(4).filter((id) => !all.includes(id));
  const gained = all.filter((id) => !before(4).includes(id));
  const readyTotal = stats.reduce((v, s) => v + s.ready, 0);
  const readyRight = stats.reduce((v, s) => v + s.readyPass, 0);
  Object.assign(summary, {
    original,
    paired,
    all,
    lost,
    gained,
    readyTotal,
    readyRight,
    steady: same(4, (r) => r.ready),
  });
  need(
    paired.length >= m.paired &&
      original.length >= m.originalIntersection &&
      all.length >= m.allIntersection,
    "多轮交集不足",
  );
  need(lost.length <= m.priorAllLost, "原稳定题退步");
  need(readyRight >= m.recommendedPrecision * readyTotal, "推荐精度不足");
  console.log(
    "四轮稳定",
    all.length,
    "新增",
    gained,
    "丢失",
    lost,
    "推荐正确",
    readyRight,
    "/",
    readyTotal,
  );
}
summary.passed = !blockers.length;
write(
  join(repeat ? series(5) : out, repeat ? "summary.json" : "results.json"),
  summary,
);
if (!summary.passed) {
  console.error(blockers);
  process.exitCode = 1;
}
