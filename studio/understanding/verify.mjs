import { read, collect, lookup } from "../portrait/cache.mjs";
import { parseCloseup } from "../vision.mjs";
import { sources } from "./inputs.mjs";
import { zoomJob } from "./zoom.mjs";
import { paths } from "./records.mjs";
const args = process.argv.slice(2);
const { initial: records, verification: zoomRecords } = paths(
  args.includes("--repeat"),
);
const [split = "development", count = "0"] = args.filter(
  (x) => x !== "--repeat",
);
if (!["development", "holdout"].includes(split))
  throw Error("指定 development 或 holdout，一次采集一个组");
const cache = read(records);
const jobs = sources(split)
  .map((s) => zoomJob(s, lookup(cache, s.body)))
  .filter(Boolean);
console.log(
  "复看",
  jobs.map((j) => j.id + " " + j.ids.join("/")),
);
await collect(
  jobs,
  zoomRecords,
  (id, content) =>
    parseCloseup(content, jobs.find((j) => j.id === id).ids.length),
  { limit: Number(count) },
);
