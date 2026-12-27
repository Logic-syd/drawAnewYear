// Bridge the accepted Studio 1.0 shortlist and the playable game. Run this
// once per approved batch. Public builds need only the prepared JPGs + data.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { lab, pigments, Game } from "../src/core.ts";
import { recipeOverlap, limits } from "../studio/palette.ts";
import { sources } from "../studio/understanding/inputs.mjs";
import { fingerprint } from "../studio/portrait/cache.mjs";
const folder = "cloak/season";
const raw = readFileSync(process.argv[2] ?? "web/selection/shortlist.zip");
const palette = unzipSync(raw, { filter: (x) => x.name === "palette.json" })[
  "palette.json"
];
const list = JSON.parse(strFromU8(palette));
assert.equal(list.length, 35);
assert.equal(new Set(list.map((r) => r.artworkId)).size, list.length);
const images = sources("all");
const answers = [];
const catalog = [];
mkdirSync(folder, { recursive: true });
for (const r of list) {
  const {
    artworkId: id,
    title,
    frame,
    sample: [x, y],
    color,
    recipe,
  } = r;
  assert.match(id, /^[A-Z]\d\d$/);
  const a = images.find((q) => q.id === id);
  assert(a && a.title === title, id);
  const { width: w, height: h, data } = a.src;
  const offset = (y * w + x) * 4;
  assert.deepEqual(r.selectionFocus, [0, 0, w, h]);
  assert.equal(
    "#" +
      Buffer.from(data.subarray(offset, offset + 3))
        .toString("hex")
        .toUpperCase(),
    color,
  );
  const [l, t, cw, ch] = frame.focus;
  assert.deepEqual(frame.localSample, [x - l, y - t]);
  assert(
    l >= 0 &&
      t >= 0 &&
      cw + l <= w &&
      ch + t <= h &&
      x >= l &&
      x < l + cw &&
      y >= t &&
      y < t + ch,
  );
  assert(frame.margin >= 10);
  const separateFrom = list
    .filter(
      (q) =>
        q !== r &&
        (Math.hypot(...lab(q.color).map((v, i) => v - lab(color)[i])) <
          limits.neighborDistance ||
          recipeOverlap(q.recipe, recipe) > limits.neighborOverlap),
    )
    .map((q) => q.artworkId);
  const item = {
    id,
    title,
    w,
    h,
    focus: frame.focus,
    location: frame.prompt,
    parts: [{ color, x, y, sample: [x, y], r: 20 }],
    measuredOpening: true,
    separateFrom,
  };
  const trial = new Game(undefined, [item]);
  const taps = recipe.map((s) => pigments.indexOf(s));
  assert(taps.length >= 7 && taps.length <= 20 && taps.every((v) => v >= 0));
  for (const i of taps) trial.add(i);
  trial.confirm();
  assert.equal(trial.result.rating, r.score);
  assert.equal(trial.result.color, r.mixed);
  assert(r.score >= 99);
  // Only encode a display copy. Sampling and scoring always use the source.
  const jpg = execFileSync(
    "magick",
    [
      "-size",
      w + "x" + h,
      "-depth",
      "8",
      "rgba:-",
      "-strip",
      "-sampling-factor",
      "4:4:4",
      "-quality",
      "83",
      "-interlace",
      "Plane",
      "jpeg:-",
    ],
    { input: data, maxBuffer: 4 << 20 },
  );
  writeFileSync(folder + "/" + id + ".jpg", jpg);
  answers.push({
    id,
    title,
    color,
    sample: [x, y],
    focus: frame.focus,
    taps,
    score: r.score,
    jpg: fingerprint(jpg),
  });
  catalog.push(item);
}
const write = (target, rows) =>
  writeFileSync(
    target,
    "[\n" + rows.map((x) => "  " + JSON.stringify(x)).join(",\n") + "\n]\n",
  );
write(folder + "/cards.json", catalog);
write("tests/season-recipes.json", answers);
console.log("35 幅原画、位置、配方已核验。题单摘要", fingerprint(palette));
