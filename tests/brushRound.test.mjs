import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { SeasonRound } from "../src/seasonRound.ts";
import { Game, score } from "../src/core.ts";
import { Mixing } from "../src/mixing.ts";
import { season } from "../cloak/season.mjs";

const orders = JSON.parse(read("tests/season-recipes.json", "utf8"));
const work = season.find((x) => x.id === "M06");
const near = [0, 3, 3, 3, 4, 4, 4, 6, 6, 6, 6, 6, 6, 7, 7];
function memory(raw = "") {
  return {
    read: () => raw,
    write: (value) => {
      raw = value;
    },
  };
}
function stroke(m, i, travel = 0, steps = 1, cancel = false) {
  m.selected = i;
  m.begin({ x: 161, y: 101 });
  if (travel)
    for (let k = 1; k <= steps; k++)
      m.move({ x: 161 + (travel * k) / steps, y: 101 });
  m.end(cancel);
}
function attempt(g, recipe = near) {
  const m = new Mixing(g);
  recipe.forEach((i) => stroke(m, i));
  g.confirm();
  return m;
}

test("接着调 · 98.9% 的月蓝外衫轻点蛤粉到 99.4%，长划添足一笔为 95.4%", () => {
  for (const [travel, score, extra] of [
    [0, 99.4, 0.25],
    [9, 99.4, 0.25],
    [54, 97.2, 0.625],
    [100, 95.4, 1],
  ]) {
    const g = new SeasonRound(memory(), [work]),
      m = attempt(g);
    const r = g.result;
    assert.equal(r.rating, 98.9);
    assert.equal(g.canAdvance, true);
    assert(g.resumeMix());
    assert(!g.resumeMix());
    assert.equal(g.mixed, r.color);
    assert.deepEqual(g.counts, r.counts);
    assert.deepEqual(g.strokesByPigment, [1, 0, 0, 3, 3, 0, 6, 2]);
    assert(g.fineBrush);
    assert(g.canAdvance);
    stroke(m, 6, travel, 1, true);
    assert.equal(g.mixed, r.color);
    assert.deepEqual(g.counts, r.counts);
    assert.equal(g.strokesByPigment[6], 6);
    stroke(m, 6, travel);
    assert.equal(g.counts[6], r.counts[6] + extra);
    assert.equal(g.strokesByPigment[6], 7);
    g.confirm();
    assert.equal(g.result.rating, score);
    assert.equal(g.best[g.art.id].rating, Math.max(98.9, g.result.rating));
    if (g.result.rating >= 99) {
      g.collect();
      assert.equal(g.savedCount, 1);
      assert(!g.canResume);
    }
    assert.equal(r.counts[6], 6);
  }
});

test("接着调 · 35 道单点参考解保持原分，重新载入后逐题可恢复最高分及真实笔数", () => {
  const store = memory();
  let g = new SeasonRound(store, season);
  while (!g.finished) {
    const ref = orders.find((o) => o.id === g.art.id);
    attempt(g, ref.taps);
    assert.equal(g.result.rating, ref.score);
    g.advance();
  }
  g = new SeasonRound(store, season);
  while (!g.finished) g.advance();
  for (let n = 0; n < 35; n++) {
    g.revisit(n);
    const prev = g.result;
    assert(g.canResume);
    g.resumeMix();
    assert.deepEqual(g.counts, g.strokesByPigment);
    assert.equal(g.mixed, prev.color);
    assert.equal(
      g.strokesByPigment.reduce((a, b) => a + b),
      orders.find((o) => o.id === g.art.id).taps.length,
    );
    g.advance();
    assert(g.finished);
  }
});

test("接着调 · 早交卷不改变前六笔的取值范围，选色、离碟和取消不加笔", () => {
  const g = new SeasonRound(memory(), [work]),
    m = new Mixing(g);
  const expected = Array(8).fill(0);
  for (let i = 0; i < 6; i++) {
    const j = i % 3;
    m.selected = j;
    m.begin({ x: 0, y: 0 });
    m.end();
    assert.equal(
      g.strokesByPigment.reduce((a, b) => a + b),
      i,
    );
    stroke(m, j, i % 2 ? 120 : 0, 3);
    expected[j] += i % 2 ? 2 : 1;
    assert.deepEqual(g.counts, expected);
    g.confirm();
    assert(g.result.rating < 99);
    assert(g.resumeMix());
    assert.equal(g.fineBrush, i === 5);
  }
  stroke(m, 1, 1);
  assert.equal(g.counts[1], expected[1] + 0.25);
  g.confirm();
  assert(g.resumeMix());
  m.clear();
  assert(!g.canSubmit && g.canAdvance && !g.fineBrush);
  assert.equal(g.mixed, null);
  assert(g.strokesByPigment.every((n) => n === 0));
  stroke(m, 4);
  assert.equal(g.counts[4], 1);
});
test("接着调 · 不同设备的采样频率不改变拖动用量，满碟不溢量，提交再调不能绕过第 100 笔", () => {
  const store = memory();
  const g = new SeasonRound(store, [work]),
    m = attempt(g);
  assert(g.resumeMix());
  for (let i = 15; i < 99; i++) {
    stroke(m, i % 8, 135, 6);
    if (i % 5 === 0) {
      g.confirm();
      assert(g.resumeMix());
    }
    assert(g.counts.reduce((a, b) => a + b) <= 30 + 1e-10);
  }
  assert(!g.overflow);
  g.confirm();
  assert(g.resumeMix());
  stroke(m, 1, 132, 22, true);
  assert(!g.overflow);
  stroke(m, 1);
  assert(g.overflow);
  assert(!g.canSubmit);
  assert(!g.canAdvance);
  m.clear();
  assert(!g.overflow);
  assert(g.canAdvance);
  for (const fine of [false, true]) {
    const states = [];
    for (const count of [1, 5, 20]) {
      const a = new SeasonRound(memory(), [work]);
      near.forEach((i) => a.add(i));
      if (fine) {
        a.confirm();
        a.resumeMix();
      }
      const m = new Mixing(a);
      stroke(m, 1, 80, count);
      states.push(a.counts);
    }
    assert.deepEqual(states[0], states[1]);
    assert.deepEqual(states[1], states[2]);
  }
});

test("接着调 · 多次提交仍可回到最好的一碟；老存档没有真实笔数时不伪造", () => {
  const store = memory();
  let g = new SeasonRound(store, [work]),
    m = attempt(g);
  assert(g.resumeMix());
  stroke(m, 6, 115);
  g.confirm();
  assert(g.result.rating < 98.9);
  assert(g.resumeMix());
  assert.equal(g.strokesByPigment[6], 7);
  g.advance();
  g.revisit(0);
  assert(g.resumeMix());
  assert.equal(g.strokesByPigment[6], 6);
  assert.equal(score(work.parts[0].color, g.mixed), 98.9);
  const raw = JSON.parse(store.read());
  const roundtrip = new Game(memory(store.read()), [work]);
  assert.equal(roundtrip.best.M06.rating, 98.9);
  for (const data of [
    null,
    undefined,
    [99, -1],
    [0, 0, 0, 0, 0, 0, 0, 0],
    Array(8).fill(80),
  ]) {
    raw.best.M06.contacts = data;
    g = new SeasonRound(memory(JSON.stringify(raw)), [work]);
    g.advance();
    g.revisit(0);
    assert.equal(g.result.rating, 98.9);
    assert(!g.canResume);
    assert(!g.resumeMix());
  }
});
