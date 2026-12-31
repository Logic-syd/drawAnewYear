// Read only the small JSON entries of a complete studio export in memory.
// Never extract an archive into the project or read image data here.
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { reviewPlan } from "./review-plan.mjs";
import assert from "node:assert/strict";

export function planExport(bytes) {
  let total = 0;
  const seen = new Set();
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (!/^(?:screening|\d+\/analysis)\.json$/.test(name)) return false;
      total += originalSize;
      assert(
        !seen.has(name) && total <= 64 * 1024 * 1024,
        "清单重复或分析记录过大",
      );
      seen.add(name);
      return true;
    },
  });
  const data = (name) => {
    assert(files[name], "请提供包含 screening.json 和逐画分析记录的工坊完整包");
    return JSON.parse(strFromU8(files[name]));
  };
  const manifest = data("screening.json");
  assert(
    ["1.2", "1.3"].includes(manifest.version) && Array.isArray(manifest.items),
    "需要 1.2 或 1.3 版 AI 筛画记录",
  );
  const skipped = manifest.items.filter((t) => t.state === "skipped");
  const suggestions = [];
  const folders = new Set();
  for (const entry of skipped) {
    assert(
      /^\d+$/.test(entry.folder) && !folders.has(entry.folder),
      "画作目录无效或重复",
    );
    folders.add(entry.folder);
    const item = data(entry.folder + "/analysis.json");
    assert.equal(item.source, entry.source, "画作与清单不一致");
    assert.equal(item.vision?.selection?.keep, false, "记录并非跳过");
    assert.deepEqual(item.vision.selection, entry.selection);
    const plan = reviewPlan(item.vision);
    if (plan)
      suggestions.push({ folder: entry.folder, source: item.source, ...plan });
  }
  return { skipped: skipped.length, suggestions };
}

if (import.meta.main) {
  assert(process.argv.length === 3, "需要提供一个工坊完整 ZIP");
  console.log(
    JSON.stringify(planExport(readFileSync(process.argv[2])), null, 2),
  );
}
