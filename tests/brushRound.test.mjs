import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { SeasonRound } from "../src/seasonRound.ts";
import { startGame } from "../src/series.ts";
import { Game, mix, score } from "../src/core.ts";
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

test("画廊入口 · 来回长划和点按用量、颜色、得分一致", () => {
  const g = startGame(memory(), () => "");
  assert(!g.inRound);
  const m = attempt(g);
  const tapped = g.result;
  g.retry();
  for (const i of near) {
    m.selected = i;
    m.begin({ x: 161, y: 101 });
    m.move({ x: 321, y: 101 });
    m.move({ x: 161, y: 101 });
    m.end();
    assert.deepEqual(g.counts, g.strokesByPigment);
  }
  assert.equal(g.mixed, mix(near));
  g.confirm();
  assert.deepEqual(g.result, tapped);
});

test("接着调 · 黛蓝补服再添一笔石绿，点、短划、长划均从 98.9% 到 99.1%", () => {
  const art = season.find((x) => x.id === "L07");
  const recipe = [2, 2, 2, 2, 2, 2, 3, 4, 4, 4, 4, 6, 6];
  for (const travel of [0, 9, 54, 100]) {
    const g = new SeasonRound(memory(), [art]),
      m = attempt(g, recipe);
    const r = g.result;
    assert.equal(r.rating, 98.9);
    assert.equal(g.canAdvance, true);
    assert(g.resumeMix());
    assert(!g.resumeMix());
    assert.equal(g.mixed, r.color);
    assert.deepEqual(g.counts, r.counts);
    assert.deepEqual(g.strokesByPigment, [0, 0, 6, 1, 4, 0, 2, 0]);
    assert(g.canAdvance);
    const preview = g.previewTap(2);
    assert.equal(g.previewTap(6), mix([...recipe, 6]));
    assert.equal(g.mixed, r.color);
    stroke(m, 2, travel, 1, true);
    assert.equal(g.mixed, r.color);
    assert.deepEqual(g.counts, r.counts);
    assert.deepEqual(g.strokesByPigment, r.counts);
    stroke(m, 2, travel);
    assert.deepEqual(g.counts, r.counts.with(2, 7));
    assert.deepEqual(g.strokesByPigment, g.counts);
    assert.equal(g.mixed, preview);
    assert.equal(g.mixed, mix([...recipe, 2]));
    g.confirm();
    assert.equal(g.result.rating, 99.1);
    assert.equal(g.best[g.art.id].rating, 99.1);
    g.collect();
    assert.equal(g.savedCount, 1);
    assert(!g.canResume);
    assert.equal(r.counts[2], 6);
  }
});

test("35 道参考解 · 点、短划、长划和混用逐笔等量，重载可恢复最高分及真实笔数", () => {
  const store = memory();
  let g = new SeasonRound(store, season);
  while (!g.finished) {
    const ref = orders.find((o) => o.id === g.art.id);
    attempt(g, ref.taps);
    assert.equal(g.result.rating, ref.score);
    const tapped = g.result;
    for (const path of [[12], [150], [0, 50, 140]]) {
      g.retry();
      const m = new Mixing(g);
      const expected = Array(8).fill(0);
      for (const [n, i] of ref.taps.entries()) {
        stroke(m, i, path[n % path.length], n % 2 ? 1 : 20);
        expected[i]++;
        assert.deepEqual(g.counts, expected);
        assert.deepEqual(g.strokesByPigment, expected);
      }
      g.confirm();
      assert.deepEqual(g.result, tapped);
    }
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

test("接着调 · 前六笔和第七笔均添一份，选色和离碟不加笔", () => {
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
    expected[j]++;
    assert.deepEqual(g.counts, expected);
    g.confirm();
    assert(g.result.rating < 99);
    assert(g.resumeMix());
  }
  stroke(m, 1, 150);
  assert.deepEqual(g.counts, expected.with(1, expected[1] + 1));
  assert.deepEqual(g.strokesByPigment, g.counts);
  g.confirm();
  assert(g.resumeMix());
  m.clear();
  assert(!g.canSubmit && g.canAdvance && !g.previousVerdict);
  assert.equal(g.mixed, null);
  assert(g.strokesByPigment.every((n) => n === 0));
  stroke(m, 4);
  assert.equal(g.counts[4], 1);
});

test("按住来回涂、离碟再入都只落一笔，笔迹继续延伸，松开后再落笔才加量", () => {
  const g = new SeasonRound(memory(), [work]);
  let deposits = 0;
  const m = new Mixing(g, () => deposits++);
  for (const i of near.slice(0, 6)) stroke(m, i);
  m.selected = 6;
  const left = { x: 161, y: 101 },
    outside = { x: 100, y: 101 };
  m.begin(outside);
  assert.equal(deposits, 6);
  m.move(left);
  const expected = [1, 0, 0, 3, 2, 0, 1, 0];
  const color = mix([...near.slice(0, 6), 6]);
  for (let k = 0; k < 200; k++) {
    m.move(left);
    m.move({ x: 321, y: 101 });
    m.move(outside);
    m.move(left);
    assert.deepEqual(g.counts, expected);
    assert.deepEqual(g.strokesByPigment, expected);
    assert.equal(g.mixed, color);
  }
  assert(m.lines.at(-1).length > 1);
  m.end();
  assert.equal(deposits, 7);
  stroke(m, 6);
  assert.equal(deposits, 8);
  assert.deepEqual(g.counts, expected.with(6, 2));
});

test("接着调 · 不同设备的采样频率不改变拖动用量，满碟不溢量，提交再调不能绕过第 100 笔", () => {
  const store = memory();
  const g = new SeasonRound(store, [work]),
    m = attempt(g);
  assert(g.resumeMix());
  for (let i = near.length; i < 99; i++) {
    const before = g.counts.slice();
    stroke(m, i % 8, 135, 6);
    if (i === 30) {
      const diluted = before.map((v) => v * (29 / 30));
      diluted[i % 8]++;
      assert.deepEqual(g.counts, diluted);
    }
    if (i % 5 === 0) {
      g.confirm();
      assert(g.resumeMix());
    }
    const total = g.counts.reduce((a, b) => a + b);
    assert(Math.abs(total - Math.min(30, i + 1)) < 1e-10);
    assert.equal(
      g.strokesByPigment.reduce((a, b) => a + b),
      i + 1,
    );
  }
  assert(!g.overflow);
  g.confirm();
  assert(g.resumeMix());
  const full = g.counts.slice(),
    marks = g.strokesByPigment.slice(),
    color = g.mixed;
  stroke(m, 1, 132, 22, true);
  assert(!g.overflow);
  assert.deepEqual(g.counts, full);
  assert.deepEqual(g.strokesByPigment, marks);
  assert.equal(g.mixed, color);
  assert(g.canSubmit && g.canAdvance);
  stroke(m, 1);
  assert(g.overflow);
  assert(!g.canSubmit);
  assert(!g.canAdvance);
  m.clear();
  assert(!g.overflow);
  assert(g.canAdvance);
  for (const resumed of [false, true]) {
    const states = [];
    for (const count of [1, 5, 20]) {
      const a = new SeasonRound(memory(), [work]);
      near.forEach((i) => a.add(i));
      if (resumed) {
        a.confirm();
        assert(a.resumeMix());
      }
      const m = new Mixing(a);
      stroke(m, 1, 80, count);
      states.push(a.counts);
    }
    assert.deepEqual(states[0], states[1]);
    assert.deepEqual(states[1], states[2]);
  }
});

test("接着调 · 旧存档的分数、小数用量和笔数各自保留，续笔添一份，取消精确还原", () => {
  // The old brush added a quarter dose of shell white on the seventh white contact.
  const legacy = {
    id: "M06",
    part: 0,
    counts: [1, 0, 0, 3, 3, 0, 6.25, 2],
    contacts: [1, 0, 0, 3, 3, 0, 7, 2],
    color: "#96A6BF",
    rating: 99.4,
  };
  const store = memory(JSON.stringify({ best: { M06: legacy } }));
  const g = new SeasonRound(store, [work]),
    m = new Mixing(g);
  g.advance();
  g.revisit(0);
  assert.equal(g.result.rating, legacy.rating);
  assert(g.resumeMix());
  for (const travel of [0, 120]) {
    stroke(m, 6, travel, 4, true);
    assert.deepEqual(g.counts, legacy.counts);
    assert.deepEqual(g.strokesByPigment, legacy.contacts);
    assert.equal(g.mixed, legacy.color);
    stroke(m, 6, travel);
    assert.deepEqual(g.counts, legacy.counts.with(6, 7.25));
    assert.deepEqual(g.strokesByPigment, legacy.contacts.with(6, 8));
    g.confirm();
    assert(g.result.rating < legacy.rating);
    assert.deepEqual(JSON.parse(store.read()).best.M06, legacy);
    g.advance();
    g.revisit(0);
    assert(g.resumeMix());
  }
});

test("接着调 · 多次提交仍可回到最好的一碟，老存档没有真实笔数时不伪造", () => {
  const store = memory();
  let g = new SeasonRound(store, [work]),
    m = attempt(g);
  assert(g.resumeMix());
  stroke(m, 6, 115);
  g.confirm();
  assert.equal(g.result.rating, 95.4);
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
