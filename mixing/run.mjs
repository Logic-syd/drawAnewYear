import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mix } from "../src/core.ts";
import { auditDecks } from "./decks.mjs";
import { measure } from "./paths.mjs";
import { checkPaths, legacyRecipes, replay } from "./accept.mjs";
import { previewEngine } from "./profile.mjs";

const baseline = JSON.parse(
  readFileSync(new URL("./baseline.json", import.meta.url)),
);
const engine = process.argv.includes("--preview")
  ? await previewEngine()
  : null;
const formula = engine?.mix ?? mix;
const { witnesses, ...decks } = auditDecks(formula);
const result = { paths: measure(formula), ...decks };
console.table(result.paths);
console.table(result.summary);
if (engine) {
  checkPaths(result.paths, baseline.paths);
  replay(engine, { ...result, witnesses }, baseline);
  result.legacy = legacyRecipes(formula);
  console.table(result.legacy, ["cards", "stillEligible"]);
} else assert.deepEqual(result, baseline);
const dir = new URL("../web/mixing/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(
  new URL(engine ? "0.2.json" : "0.1.json", dir),
  JSON.stringify({ ...result, witnesses }, null, 2),
);
console.log(
  engine
    ? "调色 0.2 · 连续补色、教学、两套题的交卷、接着调、收藏和读档通过"
    : "调色 0.1 · 整数配方、补色、两色及混合底色与原始基线一致",
);
