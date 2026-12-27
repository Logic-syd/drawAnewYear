import { readFileSync } from "node:fs";
import { fingerprint } from "../portrait/cache.mjs";

const root = new URL("../../", import.meta.url);
const ledger = new URL("tests/framing/fixtures.sha256", root);
const load = (name) =>
  readFileSync(new URL(name, root), "utf8").replaceAll("\r\n", "\n");
export function verifyRecords(get = load) {
  const files = readFileSync(ledger, "utf8").trim().split(/\r?\n/);
  const seen = new Set();
  for (const entry of files) {
    const [sha, name] = entry.split("  ");
    if (!name || seen.has(name) || fingerprint(get(name)) !== sha)
      throw Error("冻结验收资料发生变化 · " + name);
    seen.add(name);
  }
  for (const file of [
    "tests/framing/protocol.json",
    "tests/framing/crowns.json",
    "tests/framing/answer1.json",
    "tests/framing/answer2.json",
    "studio/framing/deck.mjs",
  ]) {
    if (!seen.has(file)) throw Error("基准记录缺项 · " + file);
  }
}
