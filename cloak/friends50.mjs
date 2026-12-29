// Only the public card travels to the browser. The workshop's recipes,
// validation and alternate paintings never enter the web bundle.
import { displayCard } from "./presentation.mjs";
import assert from "node:assert/strict";
import { readFileSync as read, existsSync } from "node:fs";
import { createHash } from "node:crypto";

const source = JSON.parse(
  read(
    new URL("../tests/screening/mama50/selection.json", import.meta.url),
    "utf8",
  ),
);
const sums = JSON.parse(
  read(new URL("./friends50/images.json", import.meta.url), "utf8"),
);
const cards = source
  .filter((row) => row.status === "主选")
  .map((row) => row.card);
const ids = new Set(cards.map((a) => a.id));
export const friends = cards.map((card) =>
  displayCard(card, painting(card.id + ".jpg")),
);
assert.equal(friends.length, 50);
assert.equal(ids.size, 50);
assert.deepEqual([...ids].sort(), Object.keys(sums).sort());
for (const art of friends) {
  assert(/^[A-Z]\d\d$/.test(art.id));
  assert.equal(art.parts.length, 1);
  assert(art.separateFrom.every((other) => ids.has(other) && other !== art.id));
}

export function painting(file) {
  const id = file.replace(/\.jpg$/, "");
  assert(ids.has(id));
  const add = new URL("./friends50/" + file, import.meta.url);
  const bytes = read(
    existsSync(add) ? add : new URL("./season/" + file, import.meta.url),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    sums[id],
    file,
  );
  return bytes;
}
export const edition = "mama50";
