import { writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { reportPage } from "./report.mjs";
import { evaluate } from "./audit.mjs";
import { makePlaytest } from "./playtest.mjs";
import { blindPage, summarizeVotes } from "../portrait/blind.mjs";
import { read } from "../portrait/cache.mjs";
const { values } = parseArgs({
  options: {
    split: { type: "string", default: "all" },
    out: { type: "string" },
    full: { type: "boolean" },
    repeat: { type: "boolean" },
    ballot: { type: "string", multiple: true, default: [] },
  },
});
const dir = resolve(
  values.out ??
    (values.repeat ? "web/understanding-repeat" : "web/understanding"),
);
mkdirSync(dir, { recursive: true });
const { images, result } = evaluate(values);
const trials = makePlaytest(images, result.rows);
result.human = summarizeVotes(trials, values.ballot.map(read));
console.log(
  "盲测",
  trials.length,
  "题 · 有效答卷",
  result.human.ballots,
  "无效",
  result.human.rejected.length,
);
if (result.human.rejected.length) {
  result.blockers.push("存在版本不符或不完整的答卷");
  result.passed = false;
}
writeFileSync(
  join(dir, "blind.html"),
  trials.length
    ? blindPage(trials)
    : "<!doctype html><meta charset=utf-8>暂无可用于盲测的题目",
);
writeFileSync(
  join(dir, "results.json"),
  JSON.stringify(result, null, 2) + "\n",
);
writeFileSync(join(dir, "report.html"), reportPage(result, images));
for (const [split, { main, other }] of Object.entries(result.groups)) {
  console.log(split);
  console.table({ ...main, ...other });
}
for (const r of result.rows.filter((r) => r.issues.length))
  console.log(r.id, r.title, r.issues.join(" · "));
console.log(
  result.baseline,
  result.usage,
  "开局",
  result.proof.early,
  "轻点",
  result.proof.total ?? "已回放",
);
console.log(result.passed ? "本组通过" : result.blockers.join("、"));
process.exitCode = result.passed ? 0 : 1;
