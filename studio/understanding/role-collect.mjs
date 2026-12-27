import { read, collect, lookup } from "../portrait/cache.mjs";
import { parseRoles } from "../roleRequest.mjs";
import { roleFile, roleJob } from "./roleJobs.mjs";
import { sources } from "./inputs.mjs";
import { paths } from "./records.mjs";
const args = process.argv.slice(2);
const repeat = args.includes("--repeat");
const [split = "development", count = "0"] = args.filter(
  (s) => s !== "--repeat",
);
if (!["development", "holdout"].includes(split))
  throw Error("指定 development 或 holdout，一次采集一个组");
const responses = read(paths(repeat).initial);
const jobs = sources(split, true)
  .map((s) => roleJob(s, lookup(responses, s.body)))
  .filter(Boolean);
console.log(
  "复核角色",
  jobs.map((j) => j.id),
);
await collect(
  jobs,
  roleFile(repeat),
  (id, text) => parseRoles(text, jobs.find((j) => j.id === id).ids.length),
  { limit: Number(count) },
);
