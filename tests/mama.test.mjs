import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { Game, lab, mean, pigments, colorHint } from "../src/core.ts";
import { wardrobe } from "../src/mama.ts";
import { verdict } from "../src/cloak.ts";
import { reviewDyes } from "../studio/wardrobe.ts";
import { limits, recipeOverlap } from "../studio/palette.ts";

const cases = JSON.parse(readFileSync("tests/mama-recipes.json", "utf8"));
const submit = (g, taps) => {
  for (const t of taps) g.add(t);
  g.confirm();
};
function memory() {
  let data = "";
  return {
    read: () => data,
    write: (v) => {
      data = v;
    },
  };
}

test("ten distinct paintings use reviewed targets inside their own display crops", () => {
  assert.equal(wardrobe.length, 10);
  assert.equal(new Set(wardrobe.map((a) => a.title)).size, 10);
  assert.deepEqual(
    readdirSync("cloak/art")
      .filter((f) => f.endsWith(".jpg"))
      .sort(),
    cases.map((a) => a.id + ".jpg").sort(),
  );
  for (const [i, art] of wardrobe.entries()) {
    const [part] = art.parts;
    const { id, name, color } = cases[i];
    assert.deepEqual([art.id, part.name, part.color], [id, name, color]);
    const [left, top, w, h] = art.focus;
    const [x, y] = part.sample;
    assert.ok(
      left >= 0 && top >= 0 && left + w <= art.w && top + h <= art.h,
      art.title,
    );
    assert.ok(x >= left && x < left + w && y >= top && y < top + h, art.title);
    const [matched, other] = reviewDyes(
      art.title + ".jpg",
      [art.w, art.h],
      [part, { ...part, sample: [x + 1, y] }],
    );
    assert.deepEqual(matched.subject, { location: art.location, title: name });
    assert.equal(other.subject, undefined);
    assert.ok(
      art.note.split("\n").length === 2 &&
        art.success &&
        art.question &&
        art.miss,
    );
    for (const [j, prior] of cases.slice(0, i).entries()) {
      const delta = lab(color).map((v, d) => v - lab(prior.color)[d]);
      const overlap = recipeOverlap(
        cases[i].taps.map((t) => pigments[t]),
        prior.taps.map((t) => pigments[t]),
      );
      assert(Math.hypot(...delta) >= limits.distance);
      assert(overlap <= limits.overlap);
      const shouldSeparate =
        Math.hypot(...delta) < limits.neighborDistance ||
        overlap > limits.neighborOverlap;
      assert.equal(
        art.separateFrom.includes(prior.id) ||
          wardrobe[j].separateFrom.includes(id),
        shouldSeparate,
        id + " + " + prior.id,
      );
    }
  }
});

const solutionFor = (game) => cases.find((x) => x.id === game.art.id);
const ids = (game) => game.works.map((x) => x.id);

test("shuffled decks vary the opener and later questions without changing the catalogue", (t) => {
  // Exercise different draws deterministically, without relying on a lucky shuffle.
  let seed = 5;
  t.mock.method(
    Math,
    "random",
    () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  );
  const original = wardrobe.map((x) => x.id);
  const starts = new Set(),
    secondAfterCloak = new Set();
  for (let trial = 0; trial < 300; trial++) {
    const game = new Game(undefined, wardrobe);
    const order = ids(game);
    starts.add(order[0]);
    if (order[0] === "cloak") secondAfterCloak.add(order[1]);
    assert.deepEqual(order.slice().sort(), original.slice().sort());
    assert.equal(game.art.id, order[0]);
  }
  assert.equal(starts.size, 10);
  assert(secondAfterCloak.size > 1);
  assert.deepEqual(
    wardrobe.map((x) => x.id),
    original,
  );
});

test("reopening skips the previous prompt and preserves progress even with a repeated random source", (t) => {
  t.mock.method(Math, "random", () => 0.99999);
  const store = memory();
  let game = new Game(store, wardrobe);
  const played = [];
  while (played.length < cases.length) {
    const was = game.art.id;
    game = new Game(store, wardrobe);
    if (played.length === cases.length - 1) assert.equal(game.art.id, was);
    else assert.notEqual(game.art.id, was);
    assert.deepEqual(ids(game).slice(0, game.index), played);
    assert(!played.includes(game.art.id));
    played.push(game.art.id);
    submit(game, solutionFor(game).taps);
    game.collect();
    game.advance();
  }
  assert(game.finished);
  assert.equal(game.saved.length, 10);
  const finished = new Game(store, wardrobe);
  assert.deepEqual(ids(finished), played);
  assert(finished.finished);
  finished.restart();
  assert(finished.finished && finished.allSaved);
  assert.equal(finished.saved.length, 10);
  assert.deepEqual(finished.best, game.best);
});

test("a draft cannot unlock next, and skipping a retry cannot grade its draft", () => {
  const game = new Game(memory(), wardrobe);
  const first = game.art;
  game.confirm();
  game.advance();
  assert(!game.canAdvance && !game.done);
  game.add(7);
  const draft = game.mixed;
  assert(game.canSubmit && !game.canAdvance);
  game.next();
  assert.equal(game.art, first);
  assert.equal(game.mixed, draft);
  assert.deepEqual(game.best, {});
  game.confirm();
  const submitted = game.result;
  assert(submitted.rating < 99 && game.canAdvance);
  game.retry();
  assert(game.canAdvance && !game.canSubmit);
  for (const t of solutionFor(game).taps) game.add(t);
  game.next();
  assert.notEqual(game.art, first);
  assert.deepEqual(game.best, { [first.id]: submitted });
  assert(!game.canAdvance && !game.canSubmit && !game.mixed);
});

test("only manual collection retires a work, even after reopens and skipped passes", () => {
  const store = memory();
  const series = wardrobe.slice(0, 4);
  let game = new Game(store, series);
  const [collected, high, low, other] = ids(game);
  for (const id of ids(game)) {
    submit(game, id === low ? [7] : solutionFor(game).taps);
    if (id === collected || id === other) game.collect();
    game.advance();
  }
  assert(game.finished && game.complete && !game.allSaved);
  const scores = structuredClone(game.best);
  assert(scores[high].rating >= 99 && scores[low].rating < 99);
  for (let pass = 0; pass < 3; pass++) {
    if (pass === 1) game = new Game(store, series);
    else game.restart();
    const seen = new Set();
    for (let i = 0; i < 2; i++) {
      assert(game.practicing && !game.finished && game.canAdvance);
      assert.equal(game.lastQuestion, i === 1);
      seen.add(game.art.id);
      game.advance();
    }
    assert.deepEqual(seen, new Set([high, low]));
    assert(game.finished);
    assert.deepEqual(game.best, scores);
    assert.deepEqual(ids(game), [collected, high, low, other]);
  }
  game.revisit(1);
  game.collect();
  game.advance();
  game.restart();
  assert.equal(game.art.id, low);
  assert(game.lastQuestion && game.canAdvance);
  game.advance();
  game = new Game(store, series);
  assert.equal(game.art.id, low);
  submit(game, solutionFor(game).taps);
  game.collect();
  game.advance();
  assert(game.allSaved && game.finished);
  const reopened = new Game(store, series);
  assert(reopened.finished && !reopened.canAdvance && !reopened.canSubmit);
});

test("a submitted dye is counted once across reloads, even before tapping next", () => {
  const store = memory();
  let game = new Game(store, wardrobe);
  const played = [];
  for (let i = 0; i < cases.length; i++) {
    const entry = solutionFor(game);
    assert(!played.includes(entry.id));
    played.push(entry.id);
    assert.equal(game.index, i);
    assert(!game.done && !game.mixed);
    game.advance();
    assert.equal(game.index, i);
    submit(game, entry.taps);
    assert.equal(game.result.rating, entry.score);
    assert.equal(verdict(entry.score, 0, game.art).label, "完全契合");
    assert.equal(game.saved.length, i);
    game.collect();
    game.collect();
    game = new Game(store, wardrobe);
    assert.equal(game.best[entry.id].rating, entry.score);
    assert.equal(game.saved.length, i + 1);
    assert.deepEqual(ids(game).slice(0, i + 1), played);
  }
  assert(game.complete && game.finished);
  assert.equal(mean(Object.values(game.best).map((a) => a.rating)), 99.4);
});

test("low scores never block progression, and replay cannot erase a better attempt", () => {
  const store = memory(),
    game = new Game(store, wardrobe);
  const order = ids(game);
  for (const id of order) {
    assert.equal(id, game.art.id);
    submit(game, [7]);
    assert(game.result.rating < 98);
    game.collect();
    game.advance();
  }
  assert(game.finished);
  assert.equal(game.saved.length, 0);
  const index = order.indexOf("comb");
  game.revisit(index);
  game.retry();
  assert.equal(game.art.id, "comb");
  submit(game, solutionFor(game).taps);
  game.retry();
  submit(game, [0]);
  assert(game.result.rating < 99);
  game.advance();
  const loaded = new Game(store, wardrobe);
  for (let i = 0; i < cases.length; i++) loaded.advance();
  assert(loaded.finished);
  loaded.revisit(index);
  assert.equal(loaded.art.id, "comb");
  assert.equal(loaded.result.rating, 99);
  loaded.collect();
  assert.equal(loaded.saved.length, 1);
  assert.equal(colorHint("#EEEEEE", "#222222"), "偏暗");
  assert.equal(verdict(98.9, 0, loaded.art).label, "几可乱真");
});

test("old fixed order saves migrate to shuffled prompts with valid scores and collections only", () => {
  const store = memory();
  const first = new Game(undefined, [wardrobe[0]]);
  submit(first, cases[0].taps);
  first.collect();
  const legacy = { id: "cloak", saved: first.saved, last: { cloak: 0 } };
  store.write(JSON.stringify(legacy));
  const game = new Game(store, wardrobe);
  assert.equal(game.saved.length, 1);
  assert.deepEqual(game.best, first.best);
  assert.notEqual(game.art.id, "cloak");
  assert(!game.done && !game.finished);
  for (let i = 1; i < wardrobe.length; i++) {
    assert.notEqual(game.art.id, "cloak");
    submit(game, [7]);
    game.advance();
  }
  assert(game.finished);
  const fake = { ...first.result, rating: 100 };
  store.write(
    JSON.stringify({
      ...legacy,
      best: { cloak: fake },
      result: fake,
      finished: true,
    }),
  );
  const reloaded = new Game(store, wardrobe);
  assert(!reloaded.finished && !reloaded.result);
  assert.deepEqual(reloaded.best, first.best);
  store.write(
    JSON.stringify({
      ...legacy,
      best: first.best,
      id: "comb",
      remaining: [],
      finished: false,
    }),
  );
  const resumed = new Game(store, wardrobe);
  assert.deepEqual(resumed.best, first.best);
  assert.equal(resumed.index, 1);
  assert(!["cloak", "comb"].includes(resumed.art.id));
});

test("Mom's one-line reactions change on retries, stay still during redraws and celebrate at 99", () => {
  const bands = [
    [79.9, "相去甚远"],
    [80, "货不对板"],
    [90, "还差一点"],
    [95, "略有色差"],
    [98, "几可乱真"],
    [98.9, "几可乱真"],
    [99, "完全契合"],
    [100, "完全契合"],
  ];
  for (const [position, art] of wardrobe.entries()) {
    for (const [score, label] of bands) {
      let previous;
      for (let attempt = 0; attempt < 6; attempt++) {
        const reply = verdict(score, attempt, art, position);
        assert.equal(reply.label, label);
        assert.deepEqual(verdict(score, attempt, art, position), reply);
        assert.ok(reply.line.length > 0 && reply.line.length <= 20, reply.line);
        if (score >= 99) assert.equal(reply.line, art.success);
        else assert.notEqual(reply.line, previous);
        previous = reply.line;
      }
    }
  }
  const skirt = wardrobe.find((item) => item.id === "border");
  assert.match(verdict(79.3, 0, skirt).line, /工作太久，视力不行了/);
});
