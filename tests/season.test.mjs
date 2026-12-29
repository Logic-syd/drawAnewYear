import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { createHash } from "node:crypto";
import { Game, scoreDistance, lab, pigments } from "../src/core.ts";
import { openBatch } from "../src/series.ts";
import { trialDeck } from "../src/strokeDeck.ts";
import { season } from "../cloak/season.mjs";
import { mixtures } from "../studio/strokeCheck.mjs";
import { recipeOverlap, limits } from "../studio/palette.ts";
const studio = JSON.parse(read("cloak/season/cards.json", "utf8"));
const answers = JSON.parse(read("tests/season-recipes.json", "utf8"));
const solution = Object.fromEntries(answers.map((r) => [r.id, r]));
const old = JSON.parse(read("tests/stroke-candidates.json", "utf8"));
const memory = () => {
  let value = "";
  return { read: () => value, write: (v) => (value = v) };
};
const play = (game, taps) => {
  for (const i of taps) game.add(i);
  game.confirm();
};
const collide = (a, b) => {
  const d = Math.hypot(
    ...lab(a.parts[0].color).map((v, i) => v - lab(b.parts[0].color)[i]),
  );
  const recipe = (art) => solution[art.id].taps.map((t) => pigments[t]);
  return (
    d < limits.neighborDistance ||
    recipeOverlap(recipe(a), recipe(b)) > limits.neighborOverlap
  );
};
test("三十五件 · 画作、衣饰、原色与原图坐标完整，实测每个参考解", () => {
  for (const key of [
    (r) => r.id,
    (r) => r.title,
    (r) => r.parts[0].name,
    (r) => r.parts[0].color,
  ]) {
    assert.equal(new Set(season.map(key)).size, 35);
  }
  assert.equal(season.length, 35);
  assert.equal(answers.length, 35);
  for (const art of season) {
    const r = solution[art.id],
      p = art.parts[0];
    assert(art.measuredOpening && art.piece && art.location);
    assert(
      art.success && art.miss && art.question && art.credit.includes(r.title),
    );
    assert.equal(art.note.split("\n").length, 2);
    assert(!("recipe" in art));
    assert(!("taps" in art));
    assert(!("mixed" in art));
    const analysis = studio.find((c) => c.id === art.id);
    assert.deepEqual([analysis.parts[0].x, analysis.parts[0].y], r.sample);
    assert.deepEqual(analysis.focus, r.focus);
    assert.deepEqual([p.x, p.y], p.sample);
    assert(
      Math.abs(((p.x + 0.5) * analysis.w) / art.w - r.sample[0] - 0.5) <=
        0.50001,
    );
    assert(
      Math.abs(((p.y + 0.5) * analysis.h) / art.h - r.sample[1] - 0.5) <=
        0.50001,
    );
    assert.equal(p.color, r.color);
    assert.equal(art.title, r.title);
    const [x, y, w, h] = art.focus;
    assert(x >= 0 && y >= 0 && x + w <= art.w && y + h <= art.h);
    const margin = Math.min(
      p.x + 0.5 - x,
      x + w - p.x - 0.5,
      p.y + 0.5 - y,
      y + h - p.y - 0.5,
    );
    assert(margin * Math.min(137 / w, 210 / h) >= 10);
    assert.equal(
      createHash("sha256")
        .update(read("cloak/season/" + r.id + ".jpg"))
        .digest("hex"),
      r.jpg,
    );
    const g = new Game(undefined, [art]);
    assert(r.taps.length >= 7 && r.taps.length <= 20);
    play(g, r.taps);
    assert.equal(g.result.rating, r.score);
    assert(r.score >= 99);
    assert.deepEqual(
      art.separateFrom,
      season.filter((a) => a !== art && collide(art, a)).map((a) => a.id),
    );
  }
});
test("三十五件 · 前六笔所有轻点和长划组合均达不到收藏线", () => {
  let total = 0,
    max = 0;
  const targets = answers.map((a) => lab(a.color));
  for (const { hex, contacts } of mixtures(12)) {
    if (contacts > 6) continue;
    total++;
    const [l, a, b] = lab(hex);
    for (const [x, y, z] of targets) {
      const rating = scoreDistance(Math.hypot(x - l, y - a, z - b));
      if (rating > max) max = rating;
      if (rating >= 99) assert.fail("提前达标 " + hex);
    }
  }
  assert.equal(total, 40080);
  assert(max < 99 && max >= 98);
});
test("三十五件 · 2000 轮随机抽题可抽到每个开局，连续两题颜色和配方都拉开", (t) => {
  let seed = 21;
  // Avoid retaining a stack trace for every shuffle in this stress test.
  const originalRandom = Math.random;
  t.after(() => {
    Math.random = originalRandom;
  });
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const starts = new Set(),
    second = new Set();
  const original = season.map((r) => r.id);
  for (let i = 0; i < 2000; i++) {
    const g = openBatch(season, memory(), () => "");
    starts.add(g.art.id);
    if (g.art.id === "L01") second.add(g.nextId);
    assert.equal(g.nextId, g.works[1].id);
    assert.equal(new Set(g.works).size, 35);
    for (const [j, a] of g.works.slice(1).entries())
      assert(!a.separateFrom.includes(g.works[j].id));
  }
  assert.equal(starts.size, 35);
  assert(second.size >= 10);
  assert.deepEqual(
    season.map((r) => r.id),
    original,
  );
});
test("三十五件 · 十题完整存档只沿用同一件同色的披风，九件旧藏仍可查，旧库只读", () => {
  const previous = memory(),
    store = memory();
  const v1 = new Game(previous, trialDeck());
  while (!v1.finished) {
    play(v1, old.find((r) => r.id === v1.art.id).taps);
    v1.collect();
    v1.advance();
  }
  const original = previous.read();
  const g = openBatch(season, store, previous.read);
  assert.equal(g.savedCount, 1);
  assert.equal(g.saved[0].id, "L01");
  assert.equal(g.archive.length, 9);
  assert.equal(g.index, 1);
  assert.deepEqual(Object.keys(g.best), ["L01"]);
  assert.equal(g.hasSaved("L12"), false);
  assert.equal(g.hasSaved("L23"), false);
  assert(g.archive.find((a) => a.id === "brocade" && a.name === "枣红衣摆"));
  const id = g.art.id;
  play(g, solution[id].taps);
  g.collect();
  g.advance();
  const again = openBatch(season, store, previous.read);
  assert.deepEqual(again.saved, g.saved);
  assert.equal(again.index, 2);
  assert.equal(again.archive.length, 9);
  assert.equal(again.savedCount, 2);
  assert(!again.hasSaved(again.art.id));
  assert.equal(previous.read(), original);
  const corrupt = JSON.parse(original);
  corrupt.saved.forEach((r) => (r.rating = 0));
  const fresh = openBatch(season, memory(), () => JSON.stringify(corrupt));
  assert.equal(fresh.archive.length, 0);
  assert.equal(fresh.savedCount, 0);
  assert.equal(fresh.best.L01.rating, v1.best.cloak.rating);
});
test("三十五件 · 仅提交过的能跳过，成绩单可回看任意页，未收藏会再次出现", () => {
  const store = memory();
  let g = openBatch(season, store, () => "");
  const ids = [];
  while (!g.finished) {
    const id = g.art.id;
    ids.push(id);
    assert(!g.canAdvance);
    g.add(2);
    g.advance();
    assert.equal(g.art.id, id);
    assert(!g.canAdvance);
    g.empty();
    assert(!g.canAdvance);
    play(g, solution[id].taps);
    assert(g.canAdvance);
    if (ids.length % 11) g.collect();
    g.advance();
  }
  assert.equal(g.savedCount, 32);
  for (const index of [0, 10, 19, 21, 32, 34]) {
    g.revisit(index);
    assert.equal(g.art.id, ids[index]);
    assert(g.done);
    assert.equal(g.result.rating, solution[ids[index]].score);
    g.advance();
    assert(g.finished);
  }
  g = openBatch(season, store, () => "");
  assert(g.practicing);
  const repeat = [];
  while (!g.finished) {
    assert(g.canAdvance);
    repeat.push(g.art.id);
    g.advance();
  }
  assert.deepEqual(repeat.sort(), [10, 21, 32].map((i) => ids[i]).sort());
  g.revisit(32);
  g.collect();
  g.advance();
  g.restart();
  while (!g.finished) {
    assert(!g.hasSaved(g.art.id));
    play(g, solution[g.art.id].taps);
    g.collect();
    g.advance();
  }
  assert(g.allSaved);
  assert.equal(g.savedCount, 35);
  assert(openBatch(season, store, () => "").finished);
});
