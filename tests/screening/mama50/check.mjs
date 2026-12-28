// Recheck a frozen editorial selection without opening a network connection.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { pigments, score, mix } from "../../../src/core.ts";
import { SeasonRound } from "../../../src/seasonRound.ts";
import { replay as replayLegacy } from "../../../studio/strokeCheck.mjs";
import { compareColors } from "../../../studio/screening/spacing.mjs";
const read = (file) => readFileSync(new URL(file, import.meta.url));
const json = (file) => JSON.parse(read(file));
const digest = (v) => createHash("sha256").update(v).digest("hex");
const first = json("blind.json"),
  rows = json("selection.json"),
  ui = json("browser.json");
const main = rows.filter((t) => t.status === "主选"),
  extras = rows.filter((t) => t.status === "备选");
const keys = new Map(rows.map((t) => [t.card.id, t]));
const fresh = first.items;
assert.equal(new Set(fresh.map((t) => t.sha256)).size, 30);
assert.deepEqual(
  fresh.map((t) => Number(t.number)),
  Array.from({ length: 30 }, (_, i) => 62 + i),
);
assert.deepEqual(
  ["ready", "held", "skipped"].map(
    (k) => fresh.filter((t) => t.initial === k).length,
  ),
  [21, 2, 7],
);
assert.deepEqual(
  [fresh.filter((t) => t.expected).length, fresh.filter((t) => t.hit).length],
  [24, 17],
);
assert.deepEqual(
  [
    main.length,
    extras.length,
    keys.size,
    new Set(rows.map((t) => t.number)).size,
  ],
  [50, 8, 58, 58],
);
assert.deepEqual(
  ["主选", "备选", "暂不出题"].map(
    (k) => fresh.filter((t) => t.selected === k).length,
  ),
  [18, 6, 6],
);
// The first blind run stays frozen. A new spot may change the measured
// colour and recipe, but never silently change artwork, crop or garment.
const prior = json("v1/selection.json");
const moves = json("changes.json"),
  reviews = json("review.json");
const byNumber = new Map(moves.map((m) => [m.number, m]));
assert.equal(moves.length, 23);
assert.equal(byNumber.size, moves.length);
assert.equal(moves.filter((m) => m.group === "主选").length, 18);
assert.equal(Object.keys(reviews).length, moves.length);
assert.deepEqual(
  rows.map((t) => t.number),
  prior.map((t) => t.number),
);
for (const [i, row] of rows.entries()) {
  const old = prior[i],
    m = byNumber.get(row.number),
    a = old.card.parts[0],
    b = row.card.parts[0];
  for (const prop of ["frameHash", "status", "swap"])
    assert.equal(row[prop], old[prop]);
  for (const prop of ["id", "title", "location", "focus", "question", "w", "h"])
    assert.deepEqual(row.card[prop], old.card[prop]);
  assert.equal(a.name, b.name);
  assert.deepEqual(b.sample, [b.x, b.y]);
  const [x, y, w, h] = row.card.focus;
  assert(b.x >= x && b.x < x + w && b.y >= y && b.y < y + h);
  if (!m) {
    assert.deepEqual(a, b);
    continue;
  }
  const r = reviews[m.id];
  assert(
    r?.metric.pass &&
      r.margin >= 10 &&
      r.point &&
      r.color.hit &&
      r.color.answer.baseColor &&
      r.color.answer.onCloth,
  );
  assert.equal(m.group, row.status);
  assert.deepEqual(a.sample, m.from);
  assert.deepEqual(b.sample, m.to);
  assert.notDeepEqual(a.sample, b.sample);
  assert.equal(a.color, m.original);
  assert.equal(b.color, m.color);
  assert(m.gap <= 0.042 && m.ring >= 0.43 && m.core >= 0.55);
  if (["003", "012", "019", "071"].includes(row.number))
    assert((b.y - y) / h < 0.5 && b.y < a.y);
}
for (const n of ["010", "041", "070"]) assert(!byNumber.has(n));
const oldFirst = json("v1/blind.json");
for (const [i, r] of first.items.entries()) {
  const previous = oldFirst.items[i];
  for (const key of [
    "number",
    "sha256",
    "initial",
    "hit",
    "expected",
    "cue",
    "color",
  ])
    assert.equal(r[key], previous[key]);
  if (!r.after) continue;
  assert.equal(r.after.spotRequest, previous.after.spotRequest);
  const move = byNumber.get(r.number);
  if (move) {
    assert.notEqual(r.after.colorRequest, previous.after.colorRequest);
    assert.equal(r.after.colorRequest, reviews[move.id].color.hash);
  } else assert.equal(r.after.colorRequest, previous.after.colorRequest);
}
const replay = json("replay.json");
assert.equal(replay.cached, 44);
assert.equal(replay.archive, first.updatedStudio);
assert.equal(replay.rows.length, 30);
for (const row of replay.rows) {
  const initial = first.items.find((t) => t.blind === row.id);
  assert.equal(row.state, initial.initial);
  assert.equal(row.number, initial.number);
  if (row.changed) assert(row.steps >= 7 && row.steps <= 20 && row.score >= 99);
}
const gallery = json("gallery.json");
assert.equal(gallery.compared, moves.length);
assert.deepEqual(gallery.errors, []);
assert.equal(first.archive["mama50-review.html"].sha256, gallery.sha256);
assert.equal(first.usage.requests - oldFirst.usage.requests, moves.length);
assert.equal(first.usage.originalCount, oldFirst.usage.originalCount);

for (const x of fresh) {
  if (x.hit) assert(x.expected && x.initial === "ready");
  if (!x.after) {
    assert.equal(x.selected, "暂不出题");
    continue;
  }
  const a = keys.get(x.after.gameId);
  assert.equal(x.selected, a.status);
  assert.equal(x.number, a.number);
  assert.equal(x.after.cue, a.card.location);
  assert.equal(x.after.color, a.card.parts[0].color);
  assert(x.after.marked && x.after.unmarked);
}
for (const x of rows) {
  assert(
    x.earlyMax < 99 &&
      x.shortest.length >= 7 &&
      x.shortest.length <= 20 &&
      x.gestures.length >= 7 &&
      x.gestures.length <= 20,
  );
  assert(
    x.score >= 99 &&
      x.tapScore >= 99 &&
      x.recipe.every((c) => pigments.includes(c)),
  );
  assert.equal(x.card.parts.length, 1);
  assert(x.card.measuredOpening);
  assert.equal(
    score(x.card.parts[0].color, mix(x.recipe.map((c) => pigments.indexOf(c)))),
    x.score,
  );
  assert.equal(score(x.card.parts[0].color, mix(x.shortest)), x.tapScore);
  // The archived studio proof used longer strokes to combine two doses.
  assert.equal(replayLegacy(x.card.parts[0], x.gestures).rating, x.tapScore);
  if (x.status === "备选") assert(main.some((o) => o.number === x.swap));
}
const dye = (x) => ({
  id: x.card.id,
  color: x.card.parts[0].color,
  recipe: x.recipe,
});
const players = new Set(main.map((t) => t.card.id));
let maxOther = 0;
for (const [i, x] of main.entries()) {
  assert(
    x.card.separateFrom.every((id) => id !== x.card.id && players.has(id)),
  );
  for (const y of main.slice(0, i)) {
    const pair = compareColors(dye(x), dye(y));
    assert(!pair.collides);
    maxOther = Math.max(maxOther, pair.reuse, pair.reverse);
    if (pair.avoid) assert(x.card.separateFrom.includes(y.card.id));
    assert.equal(
      x.card.separateFrom.includes(y.card.id),
      y.card.separateFrom.includes(x.card.id),
    );
  }
}
assert(maxOther < 99);
assert.equal(ui.restored, 50);
assert.deepEqual(new Set(ui.played), players);
assert.deepEqual(ui.errors, []);
for (const [index, id] of ui.played.entries())
  if (index)
    assert(!keys.get(id).card.separateFrom.includes(ui.played[index - 1]));
function checkGame(source, swipes) {
  const cards = source.map((t) => t.card);
  let snapshot = "";
  const store = {
    read: () => snapshot,
    write: (s) => {
      snapshot = s;
    },
  };
  const game = new SeasonRound(store, cards);
  for (const _ of cards) {
    const row = keys.get(game.art.id);
    assert(!game.finished && !game.canAdvance && !game.hasSaved(row.card.id));
    for (const color of row.shortest) {
      game.add(color);
      if (swipes) game.extendStroke(color, 320);
    }
    assert.deepEqual(game.counts, game.strokesByPigment);
    game.confirm();
    assert.equal(game.result.rating, row.tapScore);
    game.collect();
    assert(game.collected);
    game.advance();
  }
  assert(game.finished && game.allSaved);
  const reopened = new SeasonRound(store, cards);
  assert(reopened.finished && reopened.allSaved);
  assert.equal(reopened.saved.length, source.length);
}
checkGame(main, false);
checkGame(rows, true);
if (process.argv.includes("--pack")) {
  const path = "../../../web/screening/mama50/";
  for (const [name, info] of Object.entries(first.archive)) {
    const raw = read(path + name);
    assert.equal(raw.length, info.bytes);
    assert.equal(digest(raw), info.sha256);
    if (name === "mama50-offline.html") assert.equal(info.sha256, ui.sha256);
    if (name !== "mama50-studio.zip") continue;
    const files = unzipSync(raw);
    const get = (name) => JSON.parse(strFromU8(files[name]));
    assert.deepEqual(get("audit/marker-review.json"), reviews);
    assert.deepEqual(get("audit/marker-moves.json"), moves);
    assert.deepEqual(get("audit/portable-replay.json"), replay);
    const ledger = get("audit/requests.json").filter((r) => r.status === "ok");
    for (const r of Object.values(reviews)) {
      assert.equal(
        ledger.filter((t) => t.stage === "color" && t.hash === r.color.hash)
          .length,
        1,
      );
    }
    assert.equal(
      digest(files["取色点前后对照.pdf"]),
      first.archive["mama50-compare.pdf"].sha256,
    );
    for (const [prefix, list] of [
      ["", main],
      ["reserve/", extras],
    ]) {
      const picks = get(prefix + "palette.json");
      assert.equal(picks.length, list.length);
      assert.deepEqual(
        get(prefix + "deck.json"),
        list.map((t) => t.card),
      );
      for (const [i, p] of picks.entries()) {
        const item = list[i],
          frame = files[prefix + p.frame.file];
        assert.equal(p.artworkId, item.card.id);
        const moved = byNumber.get(item.number);
        if (moved) {
          assert.deepEqual(p.fabric.original.sample, moved.from);
          assert.equal(p.fabric.original.color, moved.original);
        }
        assert.equal(digest(frame), item.frameHash);
        assert.equal(p.color, item.card.parts[0].color);
        assert.deepEqual(p.sample, item.card.parts[0].sample);
        assert.deepEqual(p.frame.focus, item.card.focus);
        assert.deepEqual(
          p.frame.localSample,
          p.sample.map((v, j) => v - p.frame.focus[j]),
        );
        assert.deepEqual(p.recipe, item.recipe);
        assert(files[prefix + p.selection.display].length > 0);
      }
    }
  }
}
console.log(
  "30 幅初测和 23 处移点核对完成。主选 50 道，备选 8 道，游戏提交、收藏和重开通过。跨题参考配方最高 " +
    maxOther +
    "%。",
);
