// Read-only handoff check. Do not extract the archive to the filesystem,
// run its HTML, contact an API, or change any playable deck.
import { readFileSync } from "node:fs";
import { collectAll, frozenRows } from "./candidate.mjs";
import { fixture, verifyTen } from "./ten.mjs";

verifyTen();
const input =
  process.argv[2] ??
  new URL("../../web/screening/ten/run10-ready.zip", import.meta.url);
const rows = frozenRows(
  readFileSync(input),
  fixture("candidate").entries,
  fixture("images").sources,
);
collectAll(rows);
console.log(
  "题图、题干、取色点和配方与交付包一致。按游戏计分、收藏、重开后仍保留",
  rows.length,
  "题。",
);
