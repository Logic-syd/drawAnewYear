// Optional, offline re-import of the display copies. Ordinary builds need only
// the checked-in JPEGs. Match approved originals by bytes, never by ZIP order,
// a translated title or an archive path.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync as read, writeFileSync as write } from "node:fs";
import { unzipSync } from "fflate";
import { paintingLayout } from "../src/observation.ts";
import { displayCard } from "./presentation.mjs";
import originals from "./detail-sources.json" with { type: "json" };
import cards from "./season/cards.json" with { type: "json" };

const digest = (data) => createHash("sha256").update(data).digest("hex");
const json = (path) => JSON.parse(read(path));
const receipts = "tests/season-recipes.json",
  manifest = "cloak/friends50/images.json";
const answers = json(receipts),
  sums = json(manifest);
const selection = json("tests/screening/mama50/selection.json")
  .filter((row) => row.status === "主选")
  .map((row) => row.card);
const byHash = new Map(
  Object.entries(originals).map(([id, hash]) => [hash, id]),
);
const staged = new Map();
const profile = process.env.SRGB_PROFILE || "/usr/share/color/icc/sRGB.icc";

// Source pixels needed per CSS pixel in the actual opening crop. Round up
// only the long edge. The '>' flag prevents enlarging a small original.
function longEdge(card) {
  function scale(width, height) {
    return paintingLayout(card, width, height).crop.scale;
  }
  const factor = Math.max(2.7 * scale(392, 674), 2.04 * scale(430, 932));
  return Math.ceil((Math.max(card.w, card.h) * factor) / 16) * 16;
}

function prepare(input) {
  const id = byHash.get(digest(input));
  if (!id || staged.has(id)) return;
  const uses = [...cards, ...selection].filter((c) => c.id === id);
  const edge = Math.max(...uses.map(longEdge));
  assert(Number.isFinite(edge), id);
  // The approved 600 × 1121 JFIF has no private metadata and no larger
  // source. Preserve its original encoding instead of compressing it again.
  const jpg =
    id === "Y10"
      ? Buffer.from(input)
      : execFileSync(
          "magick",
          [
            "-",
            "-profile",
            profile,
            "-filter",
            "Lanczos",
            "-resize",
            edge + "x" + edge + ">",
            "-strip",
            "-sampling-factor",
            "4:2:0",
            "-quality",
            "85",
            "-interlace",
            "Plane",
            "-define",
            "jpeg:optimize-coding=true",
            "jpeg:-",
          ],
          {
            input,
            maxBuffer: 8 << 20,
            env: { ...process.env, MAGICK_THREAD_LIMIT: "2" },
          },
        );
  for (const card of uses) displayCard(card, jpg);
  const answer = answers.find((r) => r.id === id);
  const hash = digest(jpg);
  if (answer) answer.jpg = hash;
  if (id in sums) sums[id] = hash;
  const dir = answer ? "season" : "friends50";
  staged.set(id, { path: "cloak/" + dir + "/" + id + ".jpg", jpg });
  console.log(id, Math.ceil(jpg.length / 1024), "KiB");
}
for (const path of process.argv.slice(2)) {
  const entries = unzipSync(read(path), {
    filter: (f) =>
      /\.(jpe?g|png)$/i.test(f.name) &&
      !f.name.startsWith("__MACOSX/") &&
      f.originalSize <= 32 * 1024 * 1024,
  });
  for (const bytes of Object.values(entries)) prepare(bytes);
}
assert(staged.size, "请传入原始题图 ZIP 文件的路径");
for (const { path, jpg } of staged.values()) write(path, jpg);
write(manifest, JSON.stringify(sums, null, 2) + "\n");
write(
  receipts,
  "[\n" + answers.map((r) => "  " + JSON.stringify(r)).join(",\n") + "\n]\n",
);
console.log("已导入", staged.size, "幅。未提供原图的条目保持不变。");
