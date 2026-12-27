import { dataDir, dataset } from "../portrait/cache.mjs";
import { sceneRequest } from "../vision.mjs";
export const folder = new URL("../../tests/understanding/", import.meta.url);
export const records = new URL("responses.json", folder);
export function sources(split, previewsOnly = false) {
  if (!["development", "holdout", "all"].includes(split))
    throw Error("未知测试组");
  return ["development", "holdout"]
    .filter((s) => split === "all" || s === split)
    .flatMap((name) =>
      dataset(
        previewsOnly,
        name === "development" ? dataDir : folder,
        sceneRequest,
      ).map((r) => ({ ...r, split: name })),
    );
}
