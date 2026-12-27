import { parseArgs } from "node:util";
import { join } from "node:path";
import { read } from "../portrait/cache.mjs";
import { sources } from "../understanding/inputs.mjs";
import { collectTests } from "./budget.mjs";
import { frozen, out } from "./capture.mjs";
import { sceneJobs, checkJobs } from "./jobs.mjs";

const { values } = parseArgs({
  options: {
    stage: { type: "string", default: "scene" },
    limit: { type: "string", default: "0" },
    retry: { type: "boolean" },
  },
});
let tasks;
const { stage } = values;
frozen("frozen");
if (stage === "scene") tasks = sceneJobs(sources("all", true));
else if (stage === "verify") tasks = checkJobs(sources("all"));
else if (/^(?:review|baseline)-[123]$/.test(stage)) {
  const { reviewJobs } = await import("./review.mjs");
  frozen("judge");
  tasks = reviewJobs(Number(stage.slice(-1)), stage.startsWith("baseline"));
} else if (["order-a", "order-b"].includes(stage)) {
  const { comparisonJobs } = await import("./comparison.mjs");
  tasks = comparisonJobs(stage);
} else if (stage === "control-color" || stage === "control-position") {
  const { controlJobs } = await import("./controls.mjs");
  frozen("controls");
  tasks = controlJobs(stage);
} else if (["variants", "variants-verify", "variants-review"].includes(stage)) {
  const { variants } = await import("./variants.mjs");
  frozen("stress");
  const images = variants(stage === "variants");
  if (stage === "variants") tasks = sceneJobs(images, stage);
  else if (stage === "variants-verify")
    tasks = checkJobs(images, "variants", stage);
  else {
    frozen("judge");
    const { trials } = await import("./review.mjs");
    const test = read(join(out, "variants", "candidates.json"));
    if (test.selector !== frozen("selector")) throw Error("压缩图测试版本不符");
    tasks = trials(test.rows, images, stage);
  }
} else throw Error("未知测试阶段");
await collectTests(tasks, { limit: Number(values.limit), retry: values.retry });
