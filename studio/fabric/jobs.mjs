// No blind job includes its source filename, garment metadata or audit result.
import { sceneJobs, checkJobs } from "../selection/jobs.mjs";
import { trials } from "../selection/review.mjs";
import { imagesFor, live, runFor } from "./protocol.mjs";
import { compareJobs } from "./compare.mjs";

export function jobs(stage, images) {
  if (stage === "compare-a" || stage === "compare-b") return compareJobs(stage);
  if (stage === "scene") return sceneJobs(images ?? imagesFor(5, true));
  if (stage === "verify")
    return checkJobs(images ?? imagesFor(5), "scene", "verify", live);
  const match = stage.match(/^(review|prior)-([1-5])$/);
  if (!match) throw Error("未定义的检验");
  const n = Number(match[2]),
    old = match[1] === "prior";
  const run = runFor(n),
    inputs = images ?? imagesFor(n);
  let rows = run.rows;
  if (old) {
    // Costed, paired diagnostics for changed questions only. These votes
    // are not counted as votes for 1.1 and never guide production ranking.
    rows = rows.map((r) => ({
      ...r,
      previous: r.changed ? r.baseline : undefined,
    }));
  }
  return trials(rows, inputs, stage, old);
}
