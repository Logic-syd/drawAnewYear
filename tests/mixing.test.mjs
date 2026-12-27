import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, colors, mix } from "../src/core.ts";
import { Mixing } from "../src/mixing.ts";
import { wardrobe } from "../src/mama.ts";
import { trialDeck } from "../src/strokeDeck.ts";

test("two gamboge swipes warm the pink peony without erasing the base", () => {
  for (const deck of [wardrobe, trialDeck()]) {
    const peony = deck.find((item) => item.id === "peony");
    for (const passes of [0, 4, 600]) {
      const game = new Game(undefined, [peony]);
      const brush = new Mixing(game);
      const base = [6, 6, 6, 6, 4, 4, 5, 7];
      for (const i of base) game.add(i);
      const before = game.mixed;
      const original = game.counts.slice();
      brush.selected = 1;
      for (let i = 0; i < 2; i++) {
        brush.begin({ x: 131, y: 217 }); // drag from the pigment well
        brush.move({ x: 161, y: 101 });
        for (let n = 0; n < passes; n++)
          brush.move({ x: n % 2 ? 161 : 321, y: 101 });
        brush.end();
      }
      const yellow = game.counts[1];
      assert(yellow >= 2 && yellow <= 4);
      assert.deepEqual(game.counts, original.with(1, yellow));
      assert.notEqual(game.mixed, before);
      assert.notEqual(game.mixed, colors[1]);
      if (!passes) assert.equal(game.mixed, mix([...base, 1, 1]));
      else assert(yellow > 2);
      const displayed = game.mixed;
      game.confirm();
      assert.equal(game.result.color, displayed);
    }
  }
});

test("saturated strokes only displace the excess paint, preserving prior proportions", () => {
  const game = new Game();
  for (let i = 0; i < 29; i++) game.add(i < 20 ? 4 : 6);
  const original = game.counts.slice();
  game.add(1);
  const tap = game.counts.slice();
  assert.deepEqual(tap, original.with(1, 1));
  for (const length of [100, 320, 1000, 10000]) {
    game.extendStroke(1, length);
    assert(Math.abs(game.counts.reduce((a, b) => a + b) - 30) < 1e-10);
    assert(Math.abs(game.counts[4] / game.counts[6] - 20 / 9) < 1e-10);
    assert(game.counts[1] > 1 && game.counts[1] <= 5);
  }
  game.cancelStroke();
  assert.deepEqual(game.counts, original);
  game.add(6);
  for (let i = 0; i < 2; i++) {
    game.add(1);
    game.extendStroke(1, 10000);
  }
  assert(game.counts[4] + game.counts[6] >= 30 * (5 / 6) ** 2 - 1e-10);
});

test("one-tap reset clears the current brush and restores all 100 strokes without submitting", () => {
  const game = new Game(undefined, wardrobe);
  const mixing = new Mixing(game);
  const art = game.art;
  const mid = { x: 241, y: 101 };
  mixing.selected = 1;
  mixing.begin(mid);
  mixing.end();
  mixing.sheen = 1;
  mixing.begin(mid);
  mixing.move({ x: 220, y: 95 });
  mixing.clear();
  assert.equal(mixing.tip, undefined);
  assert.equal(mixing.selected, -1);
  assert.equal(mixing.sheen, 0);
  assert(!mixing.active && !mixing.lines.length);
  assert(!game.canAdvance && !game.canSubmit);
  assert.equal(game.mixed, null);
  assert.equal(game.art, art);
  for (let i = 0; i < 99; i++) game.add(1);
  assert(game.canSubmit && !game.overflow);
  game.add(1);
  assert(game.overflow && !game.canSubmit);
});

test("outside gestures do nothing; re-entry is still one dose", () => {
  const game = new Game(),
    m = new Mixing(game);
  const start = { x: 44, y: 220 },
    mid = { x: 235, y: 110 };
  m.begin(mid);
  m.move({ ...mid, x: 242 });
  m.end();
  m.selected = 0;
  m.begin(start);
  m.move({ x: 100, y: 88 });
  m.end();
  assert.deepEqual(game.counts, Array(8).fill(0));
  m.begin(start);
  for (let i = 0; i < 100; i++) {
    m.move(mid);
    m.move(start);
  }
  m.end();
  assert.deepEqual(game.counts, [1, 0, 0, 0, 0, 0, 0, 0]);
  const previous = game.mixed;
  m.selected = 2;
  m.begin(start);
  m.move(mid);
  m.end(true);
  assert.equal(game.mixed, previous);
  m.begin(start);
  m.move(mid);
  m.end();
  assert.notEqual(game.mixed, previous);

  m.clear();
  assert.equal(game.mixed, null);
  assert.equal(m.lines.length, 0);
});
test("two yellow taps survive blue strokes, outside taps and cancellation", () => {
  const g = new Game(),
    m = new Mixing(g);
  const mid = { x: 241, y: 101 },
    outside = { x: 144, y: 51 };
  m.selected = 1;
  for (let i = 0; i < 2; i++) {
    m.begin(mid);
    m.end();
  }
  m.selected = 3;
  for (let i = 0; i < 7; i++) {
    m.begin(mid);
    m.move(outside);
    m.end();
  }
  const expected = [0, 2, 0, 7, 0, 0, 0, 0];
  assert.deepEqual(g.counts, expected);
  const before = g.mixed;
  m.begin(outside);
  m.end();
  m.begin(mid);
  m.end(true);
  assert.equal(g.mixed, before);
  assert.deepEqual(g.counts, expected);
  for (let i = 0; i < 90; i++) {
    m.begin(mid);
    m.end();
  }
  assert.equal(m.lines.length, 48);
  assert.deepEqual(g.strokesByPigment, [0, 2, 0, 97, 0, 0, 0, 0]);
  assert.ok(Math.abs(g.counts[1] - 2 * (29 / 30) ** 69) < 1e-10);
  assert.ok(Math.abs(g.counts[3] + g.counts[1] - 30) < 1e-9);
  const full = [...g.counts],
    part = g.part;
  assert(!g.overflow);
  m.selected = 1;
  m.begin(mid);
  m.end(true);
  assert.deepEqual(g.counts, full);
  assert.deepEqual(g.strokesByPigment, [0, 2, 0, 97, 0, 0, 0, 0]);
  assert(!g.overflow);
  m.begin(mid);
  m.end();
  assert(g.overflow);
  const end = [...g.counts];
  g.add(5);
  assert.deepEqual(g.counts, end);
  assert.deepEqual(g.strokesByPigment, [0, 3, 0, 97, 0, 0, 0, 0]);
  g.confirm();
  assert(!g.done);
  m.clear();
  assert(!g.overflow);
  assert.equal(g.part, part);
  assert.deepEqual(g.strokesByPigment, Array(8).fill(0));
  assert.equal(g.mixed, null);
  assert.equal(m.lines.length, 0);
  assert.equal(m.selected, -1);
  g.add(1);
  g.confirm();
  assert(g.done);
});
test("ochre blends into a full red dish while dragging and cancels cleanly", () => {
  const g = new Game(),
    m = new Mixing(g);
  g.nextPart();
  g.nextPart();
  for (let n = 0; n < 30; n++) g.add(0);
  const original = g.mixed;
  m.selected = 5;
  const left = { x: 170, y: 100 },
    right = { x: 310, y: 100 };
  m.begin(left);
  m.move(right);
  const first = g.mixed;
  assert.notEqual(first, original);
  m.move(left);
  const second = g.mixed;
  assert.notEqual(second, first);
  m.end(true);
  assert.equal(g.mixed, original);
  m.begin(left);
  for (let x = 175; x <= 310; x += 5) m.move({ x, y: 100 });
  assert.equal(g.mixed, first);
  m.move(left);
  m.end();
  assert.equal(g.mixed, second);
  g.confirm();
  assert.equal(g.result.color, second);
});

test("only the checked pigment is loaded when a tap or drag enters the dish", () => {
  const g = new Game(undefined, trialDeck());
  let deposits = 0;
  const brush = new Mixing(g, () => deposits++);
  const middle = { x: 241, y: 101 };
  for (const i of [0, 1, 3, 3]) {
    brush.selected = i;
    brush.begin({ x: 44 + 87.5 * i, y: 222 });
    brush.end();
    assert.equal(g.canSubmit, false);
    assert.equal(deposits, 0);
    assert.deepEqual(g.strokesByPigment, Array(8).fill(0));
  }
  brush.begin(middle);
  brush.end();
  assert.equal(g.mixed, colors[3]);
  assert.equal(deposits, 1);
  brush.selected = 1;
  brush.begin({ x: 131, y: 222 });
  brush.move({ x: 170, y: 162 });
  assert.equal(g.mixed, colors[3]);
  brush.move(middle);
  brush.move({ x: 135, y: 162 });
  brush.move(middle);
  brush.end();
  assert.equal(deposits, 2);
  assert.deepEqual(g.counts, [0, 1, 0, 1, 0, 0, 0, 0]);
  assert.equal(g.mixed, mix([3, 1]));
  assert.deepEqual(g.strokesByPigment, [0, 1, 0, 1, 0, 0, 0, 0]);
  brush.clear();
  brush.begin(middle);
  assert.equal(g.canSubmit, false);
  assert.equal(deposits, 2);
});
