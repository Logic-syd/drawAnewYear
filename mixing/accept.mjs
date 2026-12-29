import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { eligible, mix, pigments, score, strokeWindow } from "../src/core.ts";
import { decks, teaching } from "./decks.mjs";

// Each shipped card has a reference recipe. This is separate from finding
// a new solution and does not read or migrate any player's stored recipes.
export function legacyRecipes(formula) {
  const json = (file) =>
    JSON.parse(readFileSync(new URL("../tests/" + file, import.meta.url)));
  const old = {
    wechat: json("season-recipes.json"),
    friends: json("screening/mama50/selection.json")
      .filter((row) => row.status === "主选")
      .map(({ card, recipe }) => ({
        id: card.id,
        taps: recipe.map((name) => pigments.indexOf(name)),
      })),
  };
  const report = {};
  for (const [name, recipes] of Object.entries(old)) {
    const cards = decks[name];
    assert.equal(recipes.length, cards.length);
    const below = [];
    for (const { id, parts } of cards) {
      const { taps } = recipes.find((r) => r.id === id);
      const { color } = parts[0];
      assert(taps.every((i) => pigments[i]));
      assert(eligible(score(color, mix(taps))), id);
      const rating = score(color, formula(taps));
      if (!eligible(rating)) below.push({ id, rating });
    }
    report[name] = {
      cards: cards.length,
      stillEligible: cards.length - below.length,
      below,
    };
  }
  return report;
}

export function checkPaths(paths, baseline) {
  const { four } = paths;
  assert.equal(four.paths, 56);
  assert(four.jumps <= 10 && four.later === 0);
  assert(four.medianFirst <= 0.055);
  assert(four.p90First <= baseline.four.p90First);
  assert(four.maxFirst <= baseline.four.maxFirst);
  for (const key of ["other", "mixed"]) {
    const now = paths[key],
      old = baseline[key];
    assert.equal(now.paths, old.paths);
    assert(now.second <= 0.8 * old.second, key + " · 第二笔突变");
    assert(now.later <= old.later, key + " · 第三至六笔突变");
    assert(now.p90First <= 1.05 * old.p90First);
    assert(now.maxFirst <= 1.05 * old.maxFirst);
  }
}

// Use the real stroke handler even for long passes, then reload the saved
// games. Replaying only the pure formula would miss differences in the
// capacity rules, submission, recovery or validation of a saved recipe.
function brush(engine, game, steps) {
  const pen = new engine.Mixing(game);
  for (const [k, i] of steps.entries()) {
    pen.selected = i;
    pen.begin({ x: 161, y: 101 });
    if (k % 2 === 0) {
      pen.move({ x: 321, y: 101 });
      pen.move({ x: 161, y: 101 });
    }
    pen.end();
  }
  assert.deepEqual(game.strokesByPigment, game.counts);
}

export function replay(engine, audit, baseline) {
  const game = new engine.Tutorial();
  brush(engine, game, teaching);
  game.confirm();
  assert.equal(game.result.color, audit.tutorial.color);
  assert.equal(game.result.rating, audit.tutorial.score);
  assert(game.result.rating >= 99);
  for (const name of ["wechat", "friends"]) {
    const { missing, early, cards } = audit.summary[name];
    assert.equal(missing, 0, name + " · 二十笔内无解");
    assert.equal(early, 0, name + " · 七笔前可收");
    const expected = new Map(audit.witnesses[name].map((t) => [t.id, t]));
    let data = "";
    const open = () =>
      new engine.SeasonRound(
        {
          read: () => data,
          write: (v) => {
            data = v;
          },
        },
        decks[name].slice(),
      );
    const round = open();
    for (let k = 0; k < cards; k++) {
      const { id } = round.art;
      const { steps, score, hex } = expected.get(id).solution;
      assert(
        steps.length >= strokeWindow.min && steps.length <= strokeWindow.max,
        id,
      );
      assert(!round.canAdvance);
      brush(engine, round, steps.slice(0, -1));
      round.confirm();
      assert(round.result.rating < 99 && round.canAdvance, id);
      assert(round.resumeMix(), id);
      brush(engine, round, steps.slice(-1));
      round.confirm();
      assert.equal(round.result.color, hex, id);
      assert.equal(round.result.rating, score, id);
      round.collect();
      assert(round.collected && !round.canResume, id);
      round.advance();
    }
    const restored = open();
    assert(restored.finished && restored.allSaved);
    assert.equal(restored.saved.length, cards);
    for (const { id, solution } of expected.values()) {
      assert.equal(restored.best[id].color, solution.hex, id);
      assert.equal(restored.best[id].rating, solution.score, id);
    }
  }
  const now = audit.summary.friends,
    old = baseline.summary.friends;
  assert(
    Number.isFinite(now.median95) && now.median95 <= 4 && now.simple95 >= 49,
  );
  assert(now.stuck / now.near <= old.stuck / old.near + 0.01);
}
