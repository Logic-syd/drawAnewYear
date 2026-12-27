import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { sources } from "./inputs.mjs";
import { read } from "../portrait/cache.mjs";
import { stability } from "./stability.mjs";
import { reportPage } from "./report.mjs";

const [
  dir1 = "web/understanding",
  dir2 = "web/understanding-repeat",
  out = dir1,
] = process.argv.slice(2);
const [a, b] = [dir1, dir2].map((d) => read(resolve(d, "results.json")));
const result = stability(a, b);
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, "stability.json"),
  JSON.stringify(result, null, 2) + "\n",
);
writeFileSync(
  join(out, "comparison.html"),
  reportPage(a, sources("all", true), result, b),
);
console.table(
  Object.fromEntries(
    Object.entries(result.groups.all).filter(([k]) => k !== "overlap"),
  ),
);
console.log(
  "未能两轮都通过",
  result.misses.map((r) => r.id),
);
console.log(result.passed ? "两轮均达到标准" : result.blockers.join("、"));
process.exitCode = result.passed ? 0 : 1;
