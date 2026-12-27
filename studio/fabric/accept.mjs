// Release verification reads only issued-request receipts, actual archives
// and frozen pixel-based scores. Never sends a request or reads a key.
import assert from "node:assert/strict";
import { join } from "node:path";
import { receipts, attach } from "../selection/receipt.mjs";
import { fileHash, root, write } from "../selection/capture.mjs";
import { read } from "../portrait/cache.mjs";
import { spent, ledger } from "../selection/budget.mjs";
import {
  imagesFor,
  runFor,
  orders,
  protocol,
  series,
  out,
  primary,
  lock,
  recorded,
  verifyHashList,
} from "./protocol.mjs";
import { jobs } from "./jobs.mjs";
import { compareResults } from "./compare.mjs";
import { checkOrder } from "./spacing.mjs";
import { detailJobs, scoreDetail } from "./detail.mjs";
import { secondaryJobs, scoreAlternatives } from "./secondary.mjs";
import { panelsStudy } from "./panels-study.mjs";

const selector = lock(),
  { minimums: m } = protocol;
const hashes = verifyHashList("recordings");
verifyHashList("detail");
const report = read(join(out, "results.json"));
const fresh = read(join(series(5), "summary.json"));
assert(report.passed && report.selector === selector);
assert(fresh.passed && fresh.selector === selector);
const blockers = [];
const receipt = receipts(recorded("ledger"), recorded);
const input = imagesFor(5);
for (const phase of ["scene", "verify"]) {
  const checks = receipt.verify(jobs(phase, input));
  assert(
    checks.every((r) => !r.error),
    phase + " 缺少有效请求",
  );
}
const build = fileHash(join(root, "web/丹青工坊.html"));
const shipped = read(join(out, "delivery.json"));
assert(shipped.passed && shipped.build === build);
const originals = imagesFor(1),
  compressed = imagesFor(4);
const seriesData = [];
for (const n of [...orders, 5]) {
  const images = n === 4 ? compressed : n === 5 ? input : originals;
  const run = runFor(n),
    dir = series(n);
  const audit = read(join(dir, "results.json"));
  const sha = fileHash(join(dir, "candidates.json"));
  assert.equal(sha, audit.hash);
  assert.equal(sha, n === 5 ? fresh.series[0] : report.series[n - 1]);
  const check = read(join(dir, "browser/check.json"));
  const supplement = n >= 4 ? read(join(dir, "delivery.json")) : null;
  if (supplement)
    assert(
      supplement.passed &&
        supplement.build === build &&
        supplement.hash === sha,
    );
  const delivery = supplement?.round ?? shipped.rounds[n - 1];
  assert.equal(delivery.zip, fileHash(join(dir, "browser/analysis.zip")));
  assert.equal(delivery.zip, check.zip);
  assert.equal(delivery.report, check.report);
  assert.equal(check.readyZip, fileHash(join(dir, "browser/ready.zip")));
  assert.equal(check.build, build);
  if (n === 1) {
    assert(check.reuse?.same && check.reuse.entries > images.length);
    assert.equal(check.reuse.pictures, images.length);
    assert.equal(
      check.reuse.requests,
      0,
      "同一浏览器重复导入时不应重新调用模型",
    );
  }
  assert.equal(check.ready, run.rows.filter((r) => r.ready).length);
  assert.equal(check.primary, run.rows.filter((r) => primary(r)).length);
  assert.equal(
    delivery.pixelVerified,
    run.rows.flatMap((r) => r.items.filter((p) => p.usable)).length,
  );
  assert.equal(delivery.pictures, images.length);
  const verdicts = receipt.verify(jobs("review-" + n, images));
  const baseline = receipt.verify(jobs("prior-" + n, images));
  const voted = attach(run.rows, verdicts);
  const N = audit.rows.length;
  assert.equal(
    N,
    n === 5 ? protocol.unseenReplay.count : protocol.baseline.works,
  );
  assert.equal(voted.answered, voted.list.filter((x) => x.hash).length);
  assert.equal(voted.answered, check.primary, "所有实际出题都要有独立判定");
  const validation = voted.list.slice(0, N),
    extras = voted.list.slice(N);
  const changed = run.rows.flatMap((r, i) => {
    const vote = baseline.find((t) => t.id === r.id);
    assert.equal(!!vote, !!r.changed);
    if (!r.changed) return [];
    assert(!vote.error);
    return [{ id: r.id, prior: vote.answer, after: voted.list[i], index: i }];
  });
  const changedMain = changed.filter((c) => c.index < N);
  const rates = {
    all: N,
    submitted: validation.filter((v) => v.hash).length,
    accepted: validation.filter((v) => v.pass).length,
    onCloth: validation.filter((v) => v.onCloth).length,
    baseColor: validation.filter((v) => v.baseColor).length,
    recommended: validation.filter((v, i) => run.rows[i].ready).length,
    recommendedPass: validation.filter((v, i) => run.rows[i].ready && v.pass)
      .length,
    changed: changedMain.length,
    changedPass: changedMain.filter((t) => t.after.pass).length,
    previousPass: changedMain.filter((t) => t.prior.pass).length,
  };
  if (n <= 4 && rates.accepted < m.blindOfWorks * N)
    blockers.push("第 " + n + " 轮题面盲审未达标");
  const spacing = checkOrder(n, run.rows);
  seriesData.push({
    n,
    validation,
    extras,
    changed,
    rates,
    delivery,
    readyZip: check.readyZip,
    reuse: check.reuse,
    spacing,
  });
}
const comparisons = compareResults(receipt, originals, compressed);
const proof = receipt.finish();
// This experiment evaluates a second look at held questions. It is not
// allowed to promote any of them or to affect the main release metrics.
const detail = scoreDetail(detailJobs(originals, compressed), seriesData);
const panels = panelsStudy(seriesData, originals, compressed, input);
assert.equal(panels.main.held, detail.main.count);
assert.equal(panels.fresh.held, detail.extra.count);
const alternatives = scoreAlternatives(
  secondaryJobs(originals, compressed),
  seriesData,
);
const backups = alternatives.evidence;
assert.equal(backups.model, proof.model);
const extra = detail.evidence;
assert.equal(proof.model, extra.model);
const estimate = +(proof.estimate + extra.estimate + backups.estimate).toFixed(
  7,
);
const previous = spent(ledger());
assert.equal(protocol.budget.previousUSD, previous);
const total = +(previous + estimate).toFixed(7);
assert(total <= protocol.budget.stopUSD && total <= protocol.budget.limitUSD);
const rounds = seriesData.slice(0, 4);
const adjacent = (k) => seriesData.reduce((s, r) => s + r.spacing[k][1], 0);
assert(2 * adjacent("after") <= adjacent("before"), "推荐题近邻改善不足");
const totalOf = (key) => rounds.reduce((sum, r) => sum + r.rates[key], 0);
const overall = Object.fromEntries(
  Object.keys(rounds[0].rates).map((k) => [k, totalOf(k)]),
);
assert(overall.changed > 0 && overall.all === 180);
if (overall.changedPass < overall.changed * m.blindOnChanges)
  blockers.push("变更题盲审未达到预设标准");
const stable = report.all.filter((id) =>
  rounds.every((r) => r.validation.find((q) => q.id === id)?.pass),
);
const added = stable.filter((id) => report.gained.includes(id));
const dropped = report.all.filter((id) => !stable.includes(id));
assert.equal(
  comparisons.items.length,
  overall.changed + seriesData[4].rates.changed,
);
const result = {
  version: protocol.version,
  selector,
  hashes,
  build,
  series: seriesData,
  report,
  fresh,
  overall,
  comparisons,
  detail,
  panels,
  alternatives,
  stable,
  added,
  dropped,
  cost: {
    ...proof,
    coreCalls: proof.calls,
    coreUSD: proof.estimate,
    estimate,
    calls: proof.calls + extra.calls + backups.calls,
    ok: proof.ok + extra.ok + backups.ok,
    unpriced: proof.unpriced + extra.unpriced + backups.unpriced,
    failures: proof.failures.concat(extra.failures, backups.failures),
    prices: { ...proof.prices, ...extra.prices, ...backups.prices },
    previous,
    total,
  },
  blockers,
  passed: !blockers.length,
};
write(join(out, "acceptance.json"), result);
console.table(seriesData.map((s) => s.rates));
console.log(
  "含盲审的稳定画作",
  stable.length,
  "新增",
  added,
  "本版 USD",
  estimate,
  "合计",
  total,
);
console.log(
  "独立的局部复核实验",
  detail.main,
  detail.extra,
  "达到实验标准",
  detail.eligible,
);
if (blockers.length) {
  console.error(blockers);
  process.exitCode = 1;
}
console.log(
  "同画探索，新增独立审查通过",
  alternatives.votes,
  "/",
  alternatives.observed,
  "两件都获四轮认可",
  alternatives.accepted,
  "组",
);
console.log("密纹离线诊断", panels.main, panels.fresh);
