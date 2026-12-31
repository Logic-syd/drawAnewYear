import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pigments, score } from "../src/core.ts";
import { enumerate } from "../mixing/decks.mjs";
import { previewEngine } from "../mixing/profile.mjs";
import { webRecipe } from "../studio/screening/webRecipe.ts";

const { mix } = await previewEngine();
const protocol = JSON.parse(
  readFileSync(new URL("./screening/colour/protocol.json", import.meta.url)),
);
const deck = JSON.parse(
  readFileSync(new URL("../" + protocol.deck, import.meta.url)),
)
  .filter((row) => row.status === "主选")
  .map(({ card, recipe }) => ({
    id: card.id,
    target: card.parts[0].color,
    steps: recipe.map((name) => pigments.indexOf(name)),
  }));

test("旧工坊的参考配方在网页 0.2 上有 13 题不到 99%", () => {
  assert.equal(deck.length, 50);
  const missed = deck.filter(
    ({ target, steps }) => score(target, mix(steps)) < 99,
  );
  assert.equal(missed.length, 13);
  assert.deepEqual(
    missed.map(({ id }) => id).sort(),
    protocol.oldRecipeBelow99.toSorted(),
  );
});

test("50 个原色逐题在网页引擎重放，拒绝前六笔捷径并提供 7–20 笔解", () => {
  const early = [];
  assert.equal(
    enumerate(6, (steps) => early.push(mix(steps))),
    3002,
  );
  for (const { id, target, steps } of deck) {
    assert(!early.some((color) => score(target, color) >= 99), id);
    for (const preferred of [steps, undefined]) {
      const solution = webRecipe(target, preferred);
      assert(solution, id);
      assert(solution.steps.length >= 7 && solution.steps.length <= 20, id);
      assert.equal(mix(solution.steps), solution.color, id);
      assert.equal(score(target, solution.color), solution.score, id);
      assert(solution.score >= 99, id);
      if (preferred && score(target, mix(steps)) >= 99)
        assert.deepEqual(solution.steps, steps);
    }
  }
});

test("六种颜料各一笔四舍五入恰好 99%，有效长配方也不能放行", () => {
  const six = [0, 1, 2, 3, 4, 5];
  const target = "#5D5E42";
  assert.equal(score(target, mix(six)), 99);
  assert.equal(webRecipe(target, [...six, ...six]), undefined);
  assert.equal(webRecipe(mix([2])), undefined);
});

test("找得到二十笔边界解，错误的参考配方和外部修改不能污染查找", () => {
  const target = "#7EA2D0";
  const answer = webRecipe(target, [3, 3, 3, 4, 4, 6, 6, 8]);
  assert.equal(answer.steps.length, 20);
  assert.equal(answer.score, score(target, mix(answer.steps)));
  assert(score(target, mix(answer.steps)) >= 99);
  answer.steps.length = 0;
  assert.equal(webRecipe(target).steps.length, 20);
  assert.equal(webRecipe("#FFFFFF"), undefined);
  assert.equal(webRecipe("bad"), undefined);
});
