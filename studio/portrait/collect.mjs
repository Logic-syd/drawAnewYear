import {
  cachePath,
  saveJudgeIndex,
  lookupJudgments,
  challengeFor,
  collect,
  dataset,
  recoveryJob,
  read,
  validateRegions,
} from "./cache.mjs";
const [kind, limit] = process.argv.slice(2);
if (!["detect", "judge", "recover"].includes(kind))
  throw Error(
    "请选择 detect、recover 或 judge，并指定本次允许的请求数量。省略数量仅检查缓存。",
  );
const sources = dataset(true);
let jobs = sources,
  validate = validateRegions;
if (kind === "recover") {
  const cache = read(cachePath("detect"));
  jobs = sources.map((s) => recoveryJob(s, cache)).filter(Boolean);
}
if (kind === "judge") {
  const { judgeRequests, parseJudgment } = await import("./judge.mjs");
  const { bundle } = challengeFor(sources);
  const known = lookupJudgments(bundle, read(cachePath("judge")));
  if (known.length === bundle.cases.length) {
    for (const { id, row } of known)
      if (!row.error) parseJudgment(id, row.content);
    console.log("验题已缓存", known.length, "条，本次调用 0 次");
    process.exit(0);
  }
  jobs = await judgeRequests(bundle);
  saveJudgeIndex(bundle, jobs);
  validate = parseJudgment;
}
await collect(jobs, cachePath(kind), validate, { limit: Number(limit ?? 0) });
