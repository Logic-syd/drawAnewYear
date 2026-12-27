import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  Game,
  eligible,
  lab,
  score,
  strokeWindow,
  pigments,
} from "../src/core.ts";
import { wardrobe } from "../src/mama.ts";
import { trialDeck } from "../src/strokeDeck.ts";
import { Mixing } from "../src/mixing.ts";
import { compress, mixtures, replay } from "../studio/strokeCheck.mjs";
import { limits, recipeOverlap } from "../studio/palette.ts";

const candidates = JSON.parse(
  readFileSync("tests/stroke-candidates.json", "utf8"),
);
const deck = trialDeck();

test("no recipe can reach 99 before contact 7, even with repeated long passes", () => {
  assert.equal(strokeWindow.min, 7);
  const max = candidates.map(() => 0);
  let count = 0;
  // Each of the six contacts can add either one or two units. No continuous
  // weighting occurs yet, so all permutations reduce to one count vector.
  for (const { hex, contacts } of mixtures(2 * (strokeWindow.min - 1))) {
    if (contacts >= strokeWindow.min) continue;
    count++;
    for (const [j, t] of candidates.entries())
      max[j] = Math.max(max[j], score(t.color, hex));
  }
  assert.equal(count, 40080);
  for (const [j, t] of candidates.entries())
    assert(!eligible(max[j]), t.name + " " + max[j]);
});
test("all reviewed colors have working tap and swipe witnesses and keep palette separation", () => {
  assert.equal(strokeWindow.max, 20);
  assert.equal(deck.length, 10);
  assert.equal(candidates.length, 16);
  for (const [j, row] of candidates.entries()) {
    if (j < deck.length) {
      const art = deck[j];
      assert(art.measuredOpening && !wardrobe[j].measuredOpening);
      const p = art.parts[0];
      assert.deepEqual(
        [art.id, p.name, p.sample, p.color],
        [row.id, row.name, row.sample, row.color],
      );
      const [x, y, w, h] = art.focus;
      assert(p.x >= x && p.x < x + w && p.y >= y && p.y < y + h);
    }
    for (const steps of [row.taps, row.first]) {
      assert(steps.length >= 7 && steps.length <= 20);
      const result = replay(
        row,
        steps.map((i) => [i, false]),
      );
      assert(eligible(result.rating));
      if (steps === row.taps) assert.equal(result.rating, row.score);
      const moves = compress(steps);
      assert(moves.length >= 7 && moves.length <= 20);
      assert.deepEqual(replay(row, moves), result);
    }
    for (const [i, r] of candidates.slice(0, j).entries()) {
      const gap = Math.hypot(
        ...lab(r.color).map((v, d) => v - lab(row.color)[d]),
      );
      const shared = recipeOverlap(
        row.taps.map((t) => pigments[t]),
        r.taps.map((t) => pigments[t]),
      );
      assert(gap >= limits.distance && shared <= limits.overlap);
      if (j < deck.length)
        assert.equal(
          deck[j].separateFrom.includes(r.id) ||
            deck[i].separateFrom.includes(row.id),
          gap < limits.neighborDistance || shared > limits.neighborOverlap,
        );
    }
  }
});
test("opening cap, cancellation, continuous seventh stroke, reset and submission are independent", () => {
  const game = new Game(undefined, [deck[0]]);
  const brush = new Mixing(game);
  const start = { x: 161, y: 101 },
    end = { x: 321, y: 101 };
  brush.selected = 0;
  brush.begin(start);
  brush.move(end);
  assert.equal(game.counts[0], 1);
  brush.move({ x: 181, y: 101 });
  assert.equal(game.counts[0], 2);
  for (let i = 0; i < 20; i++) {
    brush.move(end);
    brush.move(start);
  }
  assert.equal(game.counts[0], 2);
  assert.equal(game.strokesByPigment[0], 1);
  brush.end(true);
  assert.equal(game.strokesByPigment[0], 0);
  assert(!game.canSubmit);
  for (let n = 0; n < 6; n++) game.add(1);
  game.extendStroke(1, 299);
  assert.equal(game.counts[1], 6);
  game.extendStroke(1, 300);
  assert.equal(game.counts[1], 7);
  game.add(2);
  game.extendStroke(2, 450);
  assert(game.counts[2] > 1 && game.counts[2] < 2);
  assert.equal(game.counts[1], 7);
  assert.deepEqual(game.strokesByPigment, [0, 6, 1, 0, 0, 0, 0, 0]);
  game.cancelStroke();
  assert.deepEqual(game.strokesByPigment, [0, 6, 0, 0, 0, 0, 0, 0]);
  assert.equal(game.counts[1], 7);
  game.empty();
  game.add(1);
  game.confirm();
  assert(game.canAdvance && !eligible(game.result.rating));
  game.retry();
  assert.deepEqual(game.strokesByPigment, Array(8).fill(0));
  for (let n = 0; n < 21; n++) game.add(3);
  assert(game.canSubmit && !game.overflow);
  for (let n = 21; n < 100; n++) game.add(3);
  assert(game.overflow && !game.canSubmit);
});
