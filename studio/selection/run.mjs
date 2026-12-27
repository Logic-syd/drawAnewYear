// Offline, fail-closed. Regenerate candidate captures before a release.
// This command does not read an API key or make a network request.
import { join } from "node:path";
import { references } from "../understanding/reference.mjs";
import { sources } from "../understanding/inputs.mjs";
import { analyzeBatch } from "../strokeCheck.mjs";
import { out, series, write } from "./capture.mjs";
import { settings } from "./evidence.mjs";
import { inputs, auditRun, summarize } from "./audit.mjs";

const { runs, selector, rules, judge, geometry } = inputs();
const colors = [
  ...new Set(
    runs.flatMap((r) => r.rows.flatMap((row) => row.items.map((p) => p.color))),
  ),
];
console.log("独立验证所有候选的调色路径，共", colors.length, "种原画色");
const proof = analyzeBatch(colors.map((color) => ({ id: color, color })));
write(join(out, "strokes.json"), proof);
const byColor = new Map(proof.results.map((p) => [p.color, p]));
const samples = sources("all"),
  truth = references();
const audited = runs.map((run) => {
  const result = auditRun(run, samples, truth, byColor);
  write(join(series(run.run), "results.json"), result);
  if (result.safety.length) console.log(result.safety);
  return result;
});
const { stats, first, representative, blockers } = summarize(audited);
const steps = {
  mixtures: proof.total,
  early: proof.early,
  colors: colors.length,
};
const output = {
  version: settings.version,
  selector,
  rules,
  judge,
  series: runs.map((r) => r.hash),
  combined: geometry.combined,
  stats,
  first,
  representative,
  steps,
  blockers,
  passed: blockers.length === 0,
};
write(join(out, "results.json"), output);
console.table(
  stats.map(
    ({
      primary,
      usable,
      first,
      representative,
      unsafe,
      priorFirst,
      priorRepresentative,
    }) => ({
      primary,
      usable,
      priorFirst,
      first,
      priorRepresentative,
      representative,
      unsafe,
    }),
  ),
);
console.log("双轮首选", first, "代表性", representative, steps);
console.log(
  blockers.length
    ? blockers.join("、")
    : "内部选题、位置与配方检查通过。新盲审和实际 ZIP 另行核验。",
);
if (blockers.length) process.exitCode = 1;
