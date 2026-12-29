import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mix } from "../src/core.ts";
import { auditDecks } from "./decks.mjs";
import { measure } from "./paths.mjs";

const baseline = JSON.parse(
  readFileSync(new URL("./baseline.json", import.meta.url)),
);
const { witnesses, ...decks } = auditDecks(mix);
const result = { paths: measure(mix), ...decks };
const dir = new URL("../web/mixing/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(
  new URL("0.1.json", dir),
  JSON.stringify({ ...result, witnesses }, null, 2),
);
console.table(result.paths);
console.table(result.summary);
assert.deepEqual(result, baseline);
console.log("调色 0.1 · 整数配方、补色、两色及混合底色与原始基线一致");
