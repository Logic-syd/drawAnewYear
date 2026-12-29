import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { colors, lab, mix, score, colorHint } from "../src/core.ts";
import { Tutorial } from "../src/guide.ts";
import { Mixing } from "../src/mixing.ts";
import { decks, enumerate, teaching } from "../mixing/decks.mjs";
import { measure, trace } from "../mixing/paths.mjs";

const baseline = JSON.parse(
  readFileSync(new URL("../mixing/baseline.json", import.meta.url)),
);

test("调色 0.1 · 2,744 条补色路径覆盖两色顺序和已有两色的底色", () => {
  assert.deepEqual(measure(mix), baseline.paths);
  const { colors: sampled } = trace(mix, { base: [0, 0, 0, 0], add: 6 });
  assert.deepEqual(sampled.slice(0, 3), ["#C42718", "#CF3222", "#DF4836"]);
});

test("调色 0.1 · 原十题、重取色十题与同一碟朱红", () => {
  const color = mix([0, 4, 4, 5, 5, 5]);
  assert.equal(color, "#AB4A38");
  for (const [deck, rating] of [
    ["original", 99.6],
    ["retarget", 98.5],
    ["friends", 98.5],
  ]) {
    const t = decks[deck].find((c) => c.title === "仕女与侍女");
    assert.equal(score(t.parts[0].color, color), rating);
  }
  const g = new Tutorial(),
    m = new Mixing(g);
  for (const i of teaching) {
    m.selected = i;
    m.begin({ x: 160, y: 101 });
    m.move({ x: 320, y: 101 });
    m.end();
  }
  g.confirm();
  assert.deepEqual(
    { color: g.result.color, score: g.result.rating },
    baseline.tutorial,
  );
});

test("调色 0.1 · 整数份数只按组合枚举，最短解不合并长划", () => {
  const keys = new Set();
  const total = enumerate(6, (steps, inks) => {
    assert.equal(inks, new Set(steps).size);
    const key = steps.slice().sort().join();
    assert(!keys.has(key));
    keys.add(key);
  });
  assert.equal(total, 3002);
});

test("调色 0.1 · 偏暗的砖红和月蓝，提亮不保证提分", () => {
  for (const [id, drops, original, white, top] of [
    ["L25", [4, 4, 4, 5, 5, 5, 5, 6, 7, 7], 98.3, 91.2, 99.4],
    ["M06", [0, 3, 3, 3, 4, 4, 4, 6, 6, 6, 6, 6, 6, 7, 7], 98.9, 95.4, 98.5],
  ]) {
    const target = decks.friends.find((c) => c.id === id).parts[0].color;
    const start = mix(drops);
    assert.equal(colorHint(target, start), "偏暗");
    assert.equal(score(target, start), original);
    const next = colors.map((_, i) => mix([...drops, i]));
    assert(lab(next[6])[0] > lab(start)[0]);
    assert.equal(score(target, next[6]), white);
    assert.equal(Math.max(...next.map((c) => score(target, c))), top);
  }
});

test("调色 0.1 · 八种本色、黄蓝出绿、添白提亮、添墨变暗", () => {
  for (const [i, color] of colors.entries()) {
    assert.equal(mix([i]), color);
    for (const add of [6, 7]) {
      if (add === i) continue;
      const { colors: shades } = trace(mix, { base: Array(4).fill(i), add });
      const light = shades.map((hex) => lab(hex)[0]);
      for (let j = 1; j < light.length; j++)
        assert(add === 6 ? light[j] > light[j - 1] : light[j] < light[j - 1]);
    }
  }
  assert.equal(mix([1, 3]), "#3E994E");
  assert.equal(mix([0, 1]), "#E75C2C");
});
