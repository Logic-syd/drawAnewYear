// Paid development tool. Nothing in 'npm test' or the product calls it.
// A separate lock and ledger protect the original 1.0 replay and its cost.
import { parseArgs } from "node:util";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { collectTests, spent, ledger } from "../selection/budget.mjs";
import { lock, protocol, live } from "./protocol.mjs";
import { jobs } from "./jobs.mjs";

const { values } = parseArgs({
  options: {
    stage: { type: "string" },
    limit: { type: "string", default: "0" },
    retry: { type: "boolean", default: false },
  },
});
if (!values.stage)
  throw Error("请指定 scene、verify、review-N 或 prior-N，默认仅列出任务");
lock();
const { stopUSD, previousUSD, maxParallel, limitUSD } = protocol.budget;
assert.equal(spent(ledger()), previousUSD);
assert(stopUSD <= limitUSD && limitUSD <= 5 && stopUSD > previousUSD);
mkdirSync(live, { recursive: true });
const tasks = jobs(values.stage);
console.log(
  values.stage,
  tasks.length,
  "条，扣除旧版后累计可用上限 USD",
  (stopUSD - previousUSD).toFixed(6),
);
await collectTests(tasks, {
  limit: Number(values.limit),
  parallel: Math.min(4, maxParallel),
  retry: values.retry,
  directory: live,
  budgetUSD: stopUSD - previousUSD,
});
