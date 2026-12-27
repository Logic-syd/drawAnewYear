import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root, frozen } from "../selection/capture.mjs";
import { fingerprint, model, read } from "../portrait/cache.mjs";
import { sources } from "../understanding/inputs.mjs";
import { variants } from "../selection/variants.mjs";

export const protocol = read(join(root, "tests/fabric/protocol.json"));
export const live = new URL("../../tests/fabric/live/", import.meta.url);
export const recorded = (name) => read(new URL(name + ".json", live));
export const out = join(root, "web/fabric");
export const series = (n) =>
  join(out, n === 4 ? "variants" : n === 5 ? "repeat" : "run-" + n);
export const primary = (row) => row.items.find((t) => t.primary);
export const orders = [1, 2, 3, 4];

export function verifyHashList(name) {
  const sha = readFileSync(
    join(root, "tests/fabric/" + name + ".sha256"),
    "utf8",
  )
    .trim()
    .split(/\r?\n/);
  const items = new Map();
  for (const entry of sha) {
    const [sum, file] = entry.split("  ");
    assert(file && !items.has(file) && !file.includes(".."));
    const data = readFileSync(join(root, file), "utf8").replaceAll(
      "\r\n",
      "\n",
    );
    assert.equal(fingerprint(data), sum, "验收输入或代码已变动 " + file);
    items.set(file, sum);
  }
  assert(items.size);
  return fingerprint(JSON.stringify([...items]));
}
export function lock() {
  assert.equal(model, protocol.model);
  verifyHashList("baseline");
  for (const key of ["selector", "frozen", "judge", "stress", "recordings"])
    frozen(key);
  return verifyHashList("selector");
}
export function choose(images) {
  const key = (s) => fingerprint("fabric-1.1|" + s.pixels);
  const sorted = images
    .slice()
    .sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
  assert.equal(new Set(sorted.map(key)).size, protocol.baseline.works);
  return sorted.slice(0, protocol.unseenReplay.count);
}
export function imagesFor(n, previews = false) {
  if (n === 4) return variants(previews);
  const images = sources("all", previews);
  return n === 5 ? choose(images) : images;
}
export function runFor(n) {
  const run = read(join(series(n), "candidates.json"));
  assert.equal(run.fabricSelector, lock());
  assert.equal(run.run, n);
  assert.equal(run.version, "1.1");
  return run;
}
