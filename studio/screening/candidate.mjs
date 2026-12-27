// Development only. Bind checked questions to a particular download. ZIP
// timestamps and compression do not matter. Do not select or repair a colour.
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { Game, pigments } from "../../src/core.ts";
import { fingerprint } from "../portrait/cache.mjs";

export function verifiedEntries(archive, entries) {
  const expected = Object.keys(entries).sort();
  const names = new Set();
  const files = unzipSync(archive, {
    filter({ name, originalSize }) {
      assert(!names.has(name), "压缩包文件重复");
      assert(Object.hasOwn(entries, name), "题包中有未登记的文件");
      assert.equal(originalSize, entries[name].bytes, name + " 大小变化");
      names.add(name);
      return true;
    },
  });
  assert.deepEqual([...names].sort(), expected, "题包内容缺失");
  for (const key of expected) {
    assert.equal(fingerprint(files[key]), entries[key].sha256, key + " 已更改");
  }
  return files;
}

export function frozenRows(archive, entries, sources) {
  const files = verifiedEntries(archive, entries);
  const known = new Map(sources.map((t) => [t.file, t.id]));
  const palette = JSON.parse(strFromU8(files["palette.json"]));
  assert.equal(palette.length, 8);
  assert.equal(new Set(palette.map((t) => t.frame.file)).size, palette.length);
  return palette.map((p) => {
    const id = known.get(p.source);
    assert(id && files[p.frame.file]);
    assert.deepEqual(
      p.frame.localSample,
      p.sample.map((v, i) => v - p.frame.focus[i]),
    );
    return { id, p };
  });
}

function cards(rows) {
  const active = rows.filter((t) => t.p);
  assert(active.length);
  assert.equal(new Set(active.map((t) => t.id)).size, active.length);
  return active.map(({ id, p }) => ({
    id,
    measuredOpening: true,
    parts: [{ color: p.color }],
  }));
}

// Use the public methods of the actual game, in whatever order it deals.
// The test has its own in-memory store and never reads a player's data.
export function restoredIds(rows, snapshot) {
  const game = new Game({ read: () => snapshot, write() {} }, cards(rows));
  return new Set(game.saved.map((t) => t.id));
}

export function collectAll(rows) {
  let snapshot = "";
  const deck = cards(rows);
  const byId = new Map(rows.map((t) => [t.id, t.p]));
  const game = new Game(
    {
      read: () => snapshot,
      write: (data) => {
        snapshot = data;
      },
    },
    deck,
  );
  const done = new Set();
  for (let n = 0; n < deck.length; n++) {
    const id = game.art.id;
    assert(!done.has(id));
    const { recipe, mixed, score } = byId.get(id);
    assert(recipe.length >= 7 && recipe.length <= 20);
    assert(!game.canAdvance);
    for (const paint of recipe) {
      const index = pigments.indexOf(paint);
      assert(index >= 0);
      game.add(index);
    }
    game.confirm();
    assert.equal(game.result?.rating, score, id + " 配方得分与游戏不同");
    assert.equal(game.result.color, mixed, id + " 配方成色与游戏不同");
    game.collect();
    assert(game.collected, id + " 未能收藏");
    done.add(id);
    game.advance();
  }
  assert(game.finished);
  assert.deepEqual(restoredIds(rows, snapshot), done, "重开后丢失收藏");
  return snapshot;
}

// A counterfactual, never an update to a game. Count comparisons only when
// the independent person, garment and colour-family checks also agree.
export function replaySaves(runs, recipes, modeOf) {
  const snapshot = collectAll(runs[0].rows);
  const empty = () => ({
    comparable: 0,
    restored: 0,
    stillEligibleButChanged: 0,
  });
  const result = { base: empty(), scaled: empty() };
  for (const { n, rows } of runs.slice(1)) {
    const loaded = restoredIds(rows, snapshot);
    const stats = modeOf(n) === "base" ? result.base : result.scaled;
    for (const { id, checks } of recipes.sample) {
      const trial = checks.find((t) => t.n === n);
      assert(trial);
      if (trial.reuse === undefined) continue;
      stats.comparable++;
      if (loaded.has(id)) {
        assert.equal(trial.state, "passes");
        stats.restored++;
      } else if (trial.state === "passes") {
        stats.stillEligibleButChanged++;
      }
      if (trial.exact) assert(loaded.has(id));
    }
  }
  for (const key of ["base", "scaled"]) {
    const t = result[key];
    assert.equal(t.comparable, recipes[key].comparable);
    assert.equal(t.restored + t.stillEligibleButChanged, recipes[key].passes);
  }
  return result;
}
