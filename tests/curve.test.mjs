import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { colors, lab, mix as original, score } from "../src/core.ts";
import { previewEngine } from "../mixing/profile.mjs";
import { decks, enumerate, teaching } from "../mixing/decks.mjs";
import { measure, stress, trace } from "../mixing/paths.mjs";
import { checkPaths } from "../mixing/accept.mjs";

const { mix, SeasonRound, Tutorial, Mixing } = await previewEngine();
const baseline = JSON.parse(
  readFileSync(new URL("../mixing/baseline.json", import.meta.url)),
);

test("调色 0.2 · 原引擎隔离，补色路径、首笔和后续跳变均在限内", () => {
  const pair = { base: [0, 0, 0, 0], add: 6 };
  assert.deepEqual(trace(mix, pair).colors.slice(0, 3), [
    "#C42718",
    "#D23626",
    "#DF4937",
  ]);
  assert.equal(trace(original, pair).colors[1], "#CF3222");
  checkPaths(measure(mix), baseline.paths);
});

test("调色 0.2 · 额外 10,752 条路径，含三色底添第四色，跳变没有后移", () => {
  const old = stress(original),
    next = stress(mix);
  assert.deepEqual(
    next.map((t) => t.paths),
    [560, 1512, 8680],
  );
  for (const [i, t] of next.entries()) {
    assert.equal(t.paths, old[i].paths);
    assert(t.second < old[i].second);
    assert(t.later <= old[i].later);
    assert(t.meanStepChange < old[i].meanStepChange);
  }
});

test("调色 0.2 · 本色、等量对混、次序与同比放大", () => {
  assert.equal(mix([]), null);
  for (const [i, hex] of colors.entries()) {
    assert.equal(mix([i]), hex);
    for (let j = 0; j < i; j++) assert.equal(mix([i, j]), original([i, j]));
  }
  enumerate(6, (steps) => {
    const color = mix(steps);
    assert.match(color, /^#[A-F0-9]{6}$/);
    assert.equal(mix(steps.toReversed()), color);
    assert.equal(mix([...steps, ...steps, ...steps]), color);
  });
});

test("调色 0.2 · 连续六笔蛤粉提亮、墨压暗，教学照常收藏", () => {
  for (let i = 0; i < colors.length; i++) {
    for (const add of [6, 7]) {
      if (add === i) continue;
      const { colors: states } = trace(mix, { base: Array(4).fill(i), add });
      const light = states.map((hex) => lab(hex)[0]);
      for (let j = 1; j < light.length; j++)
        assert(add === 6 ? light[j] > light[j - 1] : light[j] < light[j - 1]);
    }
  }
  const game = new Tutorial();
  const path = [];
  for (const i of teaching) {
    game.add(i);
    path.push(score(game.part.color, game.mixed));
  }
  assert(Math.min(...path) >= 93);
  assert.deepEqual(path.slice(-3), [95.8, 97.6, 99.6]);
  enumerate(6, (steps) => assert(score(game.part.color, mix(steps)) < 99));
  game.confirm();
  assert.equal(game.result.color, mix(teaching));
  assert(game.result.rating >= 99);
  game.collect();
  assert(game.collected);
});

test("调色 0.2 · 一次落笔只加一份，取消、满碟稀释、百笔溢出和重调", () => {
  const g = new SeasonRound({ read: () => "", write() {} }, [decks.friends[0]]);
  const pen = new Mixing(g);
  const dab = (i, cancel = false) => {
    pen.selected = i;
    pen.begin({ x: 161, y: 101 });
    for (let k = 0; k < 8; k++) pen.move({ x: k % 2 ? 161 : 321, y: 101 });
    pen.end(cancel);
  };
  pen.selected = 1;
  assert.equal(g.mixed, null);
  const steps = [];
  for (let n = 0; n < 100; n++) {
    const i = n % 8;
    const before = g.mixed,
      counts = g.counts.slice();
    const predicted = g.previewTap(i);
    assert.deepEqual(g.counts, counts);
    assert.equal(g.mixed, before);
    dab(i, true);
    assert.equal(g.mixed, before);
    assert.deepEqual(g.counts, counts);
    dab(i);
    if (n < 99) assert.equal(g.mixed, predicted);
    else assert.equal(predicted, null);
    steps.push(i);
    assert.equal(
      g.strokesByPigment.reduce((a, b) => a + b),
      n + 1,
    );
    assert(!g.overflow || n === 99);
    if (n < 30) assert.equal(g.mixed, mix(steps));
    else {
      assert.match(g.mixed, /^#[A-F0-9]{6}$/);
      for (const [j, count] of counts.entries())
        assert(
          Math.abs(g.counts[j] - ((count * 29) / 30 + Number(i === j))) < 1e-10,
        );
    }
  }
  assert(g.overflow && !g.canSubmit);
  const last = g.mixed;
  dab(0);
  assert.equal(g.mixed, last);
  pen.clear();
  assert(!g.overflow && !g.canSubmit && !g.canAdvance);
  assert.equal(g.mixed, null);
});
