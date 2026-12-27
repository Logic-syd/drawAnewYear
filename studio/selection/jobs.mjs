// Paid collection and offline evidence validation must agree on every body.
import { read, lookup } from "../portrait/cache.mjs";
import { parseScene, parseCloseup } from "../vision.mjs";
import { parseRoles } from "../roleRequest.mjs";
import { roleJob } from "../understanding/roleJobs.mjs";
import { zoomJob } from "../understanding/zoom.mjs";
import { live } from "./budget.mjs";

export function sceneJobs(inputs, group = "scene") {
  return inputs.map(({ id, body }) => ({
    id,
    body,
    batch: group,
    validate: parseScene,
  }));
}
export function checkJobs(
  inputs,
  group = "scene",
  batch = "verify",
  directory = live,
) {
  const cache = read(new URL(group + ".json", directory));
  return inputs.flatMap((s) => {
    const row = lookup(cache, s.body);
    if (!row || row.error) {
      if (group !== "scene" && row?.error && s.split === "gallery") return [];
      throw Error("未完成全图识别 " + s.id);
    }
    const sheet = zoomJob(s, row);
    const check = sheet ?? roleJob(s, row);
    return check
      ? [
          {
            id: s.id,
            body: check.body,
            batch,
            validate: (text) =>
              (sheet ? parseCloseup : parseRoles)(text, check.ids.length),
          },
        ]
      : [];
  });
}
