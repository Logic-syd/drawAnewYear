import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { pigments } from "../../src/core.ts";
import { read, fingerprint } from "../portrait/cache.mjs";
import { root, write } from "../selection/capture.mjs";
import { spacing } from "./spacing.mjs";
const dir = join(root, "web/screening");
const page = fingerprint(readFileSync(join(root, "web/丹青工坊.html")));
function bySource(batch, sources) {
  const base = join(dir, batch);
  const record = read(base + ".json"),
    bytes = readFileSync(base + "-ready.zip");
  assert(record.portable && record.pageHash === page);
  assert.equal(fingerprint(bytes), record.readyZip);
  const raw = unzipSync(bytes, { filter: (f) => f.name === "palette.json" });
  const rows = JSON.parse(strFromU8(raw["palette.json"]));
  assert.equal(record.ready, rows.length);
  return rows.map(({ source, color, recipe }) => ({
    id: sources.find((t) => t.file === source).id,
    title: source.replace(/\.jpg$/i, ""),
    color,
    recipe,
  }));
}
const cards = read(join(root, "cloak/season/cards.json"));
const existing = read(join(root, "tests/season-recipes.json")).map((t) => {
  const p = cards.find((x) => x.id === t.id);
  assert.equal(p.parts[0].color, t.color);
  return {
    id: t.id,
    title: p.title,
    color: t.color,
    recipe: t.taps.map((i) => pigments[i]),
  };
});
const six = bySource(
  "browser/six",
  read(join(root, "tests/screening/sources.json")),
);
const ten = bySource(
  "ten/run10",
  read(join(root, "tests/screening/ten/images.json")).sources,
);
assert.equal(cards.length, existing.length);
assert.deepEqual([existing.length, six.length, ten.length], [35, 2, 8]);
const result = spacing([...existing, ...six], ten);
assert.equal(result.pairs.length, 324);
const possible = result.pairs.filter((p) => p.collides);
write(join(dir, "ten/spacing.json"), result);
console.log(
  "新旧题两两比较",
  result.pairs.length,
  "对，同时达到 99% 的必要条件成立",
  possible.length,
  "对",
);
console.log(
  "本批建议顺序",
  result.best?.sequence.map((t) => t.id).join(" ") || "没有完全错开的顺序",
);
console.log(
  "最近的两题",
  result.closest.slice().sort((a, b) => a.gap - b.gap)[0],
);
