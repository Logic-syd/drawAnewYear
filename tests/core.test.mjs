import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Game,
  mean,
  mix,
  score,
  scoreDistance,
  eligible,
  feedback,
} from "../src/core.ts";
import { gallery } from "../src/gallery.ts";
import { readFileSync } from "node:fs";
const solutions = JSON.parse(readFileSync("tests/solutions.json", "utf8"));

test("50 distinct works, 105 reachable colors; no repeats inside a pass", () => {
  const g = new Game(),
    seen = new Set();
  let count = 0;
  for (let i = 0; i < 50; i++) {
    const a = g.art;
    assert(!seen.has(a.id));
    seen.add(a.id);
    assert(a.credit && a.note);
    const parts = new Set();
    for (let j = 0; j < a.parts.length; j++) {
      const p = g.part,
        recipe = solutions[a.id][g.current];
      assert(!parts.has(p.name));
      parts.add(p.name);
      assert.equal(g.fills[g.current], null);
      assert(g.fills.every((v, k) => k === g.current || v === undefined));
      assert(recipe.length <= 7);
      for (const i of recipe) g.add(i);
      assert.equal(mix([...recipe].reverse()), g.mixed);
      assert.equal(mix([...recipe, ...recipe]), g.mixed);
      g.confirm();
      assert.ok(g.result.rating >= 99, a.title + p.name);
      assert.deepEqual(
        g.result.counts,
        Array.from(
          { length: 8 },
          (_, i) => recipe.filter((v) => v === i).length,
        ),
      );
      g.collect();
      assert(g.collected);
      count++;
      g.retry();
      assert.equal(g.part, p);
      assert.equal(g.mixed, null);
      g.nextPart();
    }
    g.next();
    assert.notEqual(g.art, a);
  }
  assert.equal(count, 105);
  assert.equal(g.saved.length, count);
  assert.equal(new Set(gallery.map((a) => a.title)).size, 50);
});
test("scores, message and collection thresholds", () => {
  assert.equal(mix([]), null);
  assert.equal(scoreDistance(0.015), 97.3);
  assert.equal(scoreDistance(0.000001), 99.9);
  assert.equal(score("#000000", "#FFFFFF"), 0);
  assert.equal(score("#123456", "#123456"), 100);
  assert.equal(mean([100, 100, 99.9]), 99.9);
  assert.equal(mean([98.7, 96.2, 99.1]), 98);
  assert.match(feedback(97.9, "#222222", "#333333"), /偏/);
  assert.doesNotMatch(feedback(98, "#111111", "#111112"), /偏/);
  assert(!eligible(98.9));
  assert(eligible(99));
});
test("collection survives restart, rejects low scores, deduplicates and tolerates blocked storage", () => {
  let data = "";
  const store = { read: () => data, write: (v) => (data = v) };
  let g = new Game(store);
  g.add(0);
  g.confirm();
  g.collect();
  assert.equal(g.saved.length, 0);
  g.retry();
  for (let i = 0; i < 30; i++) g.add(i % 6 === 5 ? 7 : 3);
  g.add(3);
  assert.ok(g.counts.some((n) => !Number.isInteger(n)));
  assert.ok(g.counts.reduce((a, b) => a + b) > 7);
  g.confirm();
  g.collect();
  g.collect();
  const entry = g.result;
  g.next();
  g = new Game(store);
  assert.deepEqual(g.saved, [entry]);
  assert.equal(g.local, true);
  assert.notEqual(g.art.id, "mirror");
  assert.ok(data.length < 2000);
  const legacy = JSON.parse(data);
  delete legacy.saved[0].counts;
  legacy.saved[0].drops = solutions.mirror[0];
  data = JSON.stringify(legacy);
  legacy.saved[0].color = mix(legacy.saved[0].drops);
  legacy.saved[0].rating = score(
    gallery[0].parts[0].color,
    legacy.saved[0].color,
  );
  data = JSON.stringify(legacy);
  assert.equal(new Game(store).saved.length, 1);
  const blocked = new Game({
    read() {
      throw Error();
    },
    write() {
      throw Error();
    },
  });
  assert(!blocked.local);
});
test("picking a different painting resets mixing, remembers the work and rotates parts", () => {
  let data = "";
  const store = { read: () => data, write: (v) => (data = v) };
  let g = new Game(store);
  g.add(2);
  g.choose("mirror");
  assert.ok(g.mixed);
  g.choose("bunian");
  const part = g.part;
  assert.equal(g.mixed, null);
  assert.equal(g.art.id, "bunian");
  g = new Game(store);
  assert.equal(g.part, part);
  g.choose("mirror");
  g.choose("bunian");
  assert.notEqual(g.part, part);
  for (let i = 0; i < 48; i++) {
    g.next();
    assert(!["mirror", "bunian"].includes(g.art.id));
  }
});

test("each theme cycles its own regions, with attainable recipes", () => {
  const g = new Game();
  for (const [i, names] of [
    ["外衣", "宫女衣", "裙摆", "骑装"],
    ["妆匣", "椅背", "屏风"],
    ["果盘", "酒具"],
  ].entries()) {
    for (const name of names) {
      g.startTheme(i, true);
      assert.equal(g.part.name, name);
      for (const pigment of solutions[g.art.id][g.current]) g.add(pigment);
      g.confirm();
      assert.ok(g.result.rating >= 99);
    }
    g.startTheme(i, true);
    assert.equal(g.part.name, names[0]);
  }
});
