import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import {
  dataset,
  recoveryJob,
  read,
  dataDir,
  lookup,
  cachePath,
  lookupJudgments,
  challengeFor,
  fingerprint,
  model,
  usageSummary,
} from "./cache.mjs";
import {
  auditPredictions,
  checkInventory,
  predict,
  metricsFor,
  makeTrials,
  compare,
  summaryOf,
} from "./checks.mjs";
import { summarizeVotes, blindPage } from "./blind.mjs";
import { gradeChallenge, challengePage } from "./challenge.mjs";
import { parseJudgment } from "./judge.mjs";
import { reportPage } from "./report.mjs";

const { values: options } = parseArgs({
  options: {
    full: { type: "boolean" },
    strict: { type: "boolean" },
    out: { type: "string", default: "web/portraits" },
    baseline: { type: "string" },
    ballot: { type: "string", multiple: true, default: [] },
  },
});
const sources = dataset();
const reference = read(new URL("reference.json", dataDir));
checkInventory(sources, reference);
const version =
  reference.revision +
  "-" +
  fingerprint(
    JSON.stringify([
      reference,
      sources.map((s) => [s.id, s.group, s.pixels, s.preview]),
    ]),
  ).slice(0, 12);
const cache = read(cachePath("detect"));
const entries = sources.map((s) => lookup(cache, s.body));
const recovered = sources.map((s) => {
  const job = recoveryJob(s, cache);
  return job ? lookup(cache, job.body) : null;
});
const predictions = sources.map((s, i) =>
  predict(s, recovered[i] ?? entries[i]),
);
const { rows, proof } = auditPredictions(
  sources,
  reference,
  predictions,
  options.full,
);
rows.forEach((r, i) => {
  r.recovered = !!recovered[i] && !r.error;
});
const metrics = metricsFor(rows);
const trials = makeTrials(sources, rows);
const human = summarizeVotes(trials, options.ballot.map(read));
const { bundle, key } = challengeFor(sources);
const qcache = read(cachePath("judge")),
  answers = [],
  judgments = [];
for (const { id, row: result } of lookupJudgments(bundle, qcache)) {
  judgments.push(result);
  if (!result.error) answers.push(parseJudgment(id, result.content));
}
const judge = gradeChallenge(
  key,
  answers.length ? { version: bundle.version, answers } : null,
);
judge.cases = key.answers.map((k) => {
  const q = bundle.cases.find((q) => q.id === k.id);
  const actual = answers.find((a) => a.id === k.id)?.decision ?? null;
  return { ...k, title: q.title, prompt: q.prompt, actual };
});
const usage = {
  detect: usageSummary([...entries, ...recovered].filter(Boolean)),
  judge: usageSummary(judgments),
  liveCalls: 0,
};
const result = {
  version,
  model,
  groups: reference.groups,
  rows,
  metrics,
  proof,
  human,
  judge,
  challengeVersion: bundle.version,
  usage,
};
const baseline = options.baseline ?? new URL("baseline.json", dataDir);
result.comparison = existsSync(baseline)
  ? compare(read(baseline), result)
  : null;
if (options.baseline && !result.comparison) throw Error("指定基线文件不存在");
result.blockers = [];
const problem = (v) => result.blockers.push(v);
if (rows.some((r) => r.error) || answers.length !== key.answers.length)
  problem("采集不完整");
if (!metrics.hard.passed) problem("技术校验未通过或没有候选");
if (result.comparison?.regressions.length) problem("与基线相比有退步");
if (human.rejected.length) problem("导入了无效或重复答卷");
const technical = result.blockers.length;
if (Object.values(metrics).some((m) => m.passed === false))
  problem("参考题未达到自动筛查目标");
if (rows.some((r) => r.status === "review")) problem("有待复核的画");
if (!judge.passed) problem("独立验题未通过");
if (human.status !== "pass")
  problem(human.status === "pending" ? "真人盲测未完成" : "真人盲测未通过");
result.exitCode = technical
  ? 1
  : options.strict && result.blockers.length
    ? 2
    : 0;

const dir = resolve(options.out);
mkdirSync(dir, { recursive: true });
const save = (name, data) =>
  writeFileSync(
    join(dir, name),
    typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n",
  );
save("results.json", result);
save("snapshot.json", summaryOf(result));
save("challenge.json", bundle);
save("review.html", challengePage(bundle));
save(
  "blind.html",
  trials.length
    ? blindPage(trials)
    : "<!doctype html><meta charset=utf-8>没有符合参照的盲测题。",
);
save("report.html", reportPage(result, sources));
console.table(Object.values(metrics));
for (const r of rows)
  console.log(
    r.id,
    r.title,
    r.status,
    r.items
      .map(
        (p) =>
          (p.primary ? "*" : "") + p.garment.tone + p.garment.label + p.color,
      )
      .join(" "),
    r.issues.join("、"),
  );
console.log(
  "独立验题",
  judge.status,
  judge.answered,
  "/",
  judge.total,
  "真人盲测",
  human.ballots,
  "份",
  trials.length,
  "题",
  usage,
);
console.log("检查结论", result.blockers.join(" · ") || "本轮通过", dir);
process.exitCode = result.exitCode;
