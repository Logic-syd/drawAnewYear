import { replaySaves } from "./candidate.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { root, write } from "../selection/capture.mjs";
import {
  fixture,
  initial,
  post,
  confirmation,
  additionalRounds,
  finalRounds,
  mode,
  rounds,
  verifyTen,
} from "./ten.mjs";
import { grade } from "./ten-grade.mjs";
import { sameDress, stability } from "./consistency.mjs";
import { retention } from "./retention.mjs";
import { exported } from "./exports.mjs";

verifyTen();
const folder = join(root, "web/screening/ten");
const { sources } = fixture("images");
const { entries } = fixture("protocol");
const wanted = entries.filter((t) => t.accept.length).map((t) => t.id);
const regions = fixture("regions").items;
assert.deepEqual(
  wanted,
  Object.keys(regions).filter((id) => regions[id]),
);
assert.equal(wanted.length, 8);
const actual = rounds.map((n) => exported(folder, n, sources));
const history = actual.map(({ n, metrics, proofs, rows }) => {
  const marks = rows.map((row) => grade(n, row));
  const hits = marks.filter((t) => t.status === "hit").length;
  const misses = marks.filter((t) => t.status === "miss").map((t) => t.id);
  const wrong = marks.filter((t) => t.status === "wrong").map((t) => t.id);
  console.log(
    n,
    "推荐",
    metrics.ready,
    "命中",
    hits,
    "漏选",
    misses,
    "错选",
    wrong,
  );
  return { n, hits, misses, wrong, metrics, proofs, marks };
});
const stable = stability(actual.map((r) => r.rows));
const compare = stable.keep.map((id) => ({
  id,
  ...sameDress(actual.map((r) => r.rows.find((t) => t.id === id).p)),
}));
console.log(
  "各轮均收",
  stable.keep,
  "有出入",
  stable.changed,
  "需核对衣名或轮廓",
  compare.filter((t) => !t.stable).map((t) => t.id),
);
const recipes = retention(actual, mode);
const saves = replaySaves(actual, recipes, mode);
console.log("沿用同一题号更换目标色的读档对照", saves);
write(join(folder, "results.json"), { history, stable, compare, recipes, saves });
for (const r of history) {
  assert.deepEqual(r.wrong, [], r.n + " 原图位置或取色异常");
  assert(r.hits >= 7);
  assert.equal(r.metrics.ready, r.hits);
  assert.equal(r.metrics.kept, r.hits);
}
assert.equal(
  history.find((r) => r.n === initial.at(-1)).hits,
  8,
  "第五轮原图仍有漏选",
);
for (const group of [post, confirmation, additionalRounds, finalRounds]) {
  const raw = history.filter(
    (r) => group.includes(r.n) && mode(r.n) === "base",
  );
  assert.equal(raw.length, 3);
  assert(
    raw.reduce((k, r) => k + r.hits, 0) >= 22,
    "追加的三轮原图命中不足 22/24",
  );
}

assert.equal(history[0].hits, 8, "交付的原图题包应选对八幅");
// This replay includes an initial skirt/pants conflict. The label,
// colour and point should survive a fresh import under a different name.
assert(
  history.find((t) => t.n === 25)?.metrics.correctedFromHistory,
  "更正下装名称的复核记录必须能在改名后沿用",
);
