// Inputs are the same re-encoded JPEGs as the app. No reference data here.
import { collect } from "../portrait/cache.mjs";
import { sources } from "./inputs.mjs";
import { paths } from "./records.mjs";
const args = process.argv.slice(2);
const { initial: records } = paths(args.includes("--repeat"));
const [split = "development", count = "0", ...ids] = args.filter(
  (x) => x !== "--repeat",
);
if (!["development", "holdout"].includes(split))
  throw Error("指定 development 或 holdout，一次采集一个组");
const jobs = sources(split, true).filter(
  (s) => !ids.length || ids.includes(s.id),
);
if (ids.length && ids.length !== jobs.length)
  throw Error("未找到或重复的画作编号");
// Keep the raw JSON and grade invalid structures as failures in the runner.
await collect(jobs, records, (_, content) => JSON.parse(content), {
  limit: Number(count),
});
