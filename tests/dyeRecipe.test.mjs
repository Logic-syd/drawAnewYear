import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { eligible, mix, score, strokeWindow } from "../src/core.ts";
import { dyeRecipe } from "../studio/dyeRecipe.ts";
import { compress, replay } from "../studio/strokeCheck.mjs";

test("the offline dye index rejects six-contact shortcuts even when a longer recipe works", () => {
  // Two long passes plus four taps use all six contacts and six pigments.
  // Restricting shortcut checks to the smaller witness palette would miss it.
  const shortcut = [0, 0, 1, 2, 3, 4, 6, 6];
  const color = mix(shortcut);
  const longer = [5, 5, 5, 5, 6, 6, 6, 7, 7, 7, 7, 7];
  assert.equal(compress(shortcut).length, 6);
  assert.equal(replay({ color }, compress(shortcut)).rating, 100);
  assert(eligible(score(color, mix(longer))));
  assert.equal(dyeRecipe(color), undefined);
  assert.equal(dyeRecipe(mix([2])), undefined);
  assert.equal(dyeRecipe("#FFFFFF"), undefined);
  assert.equal(dyeRecipe("bad"), undefined);
});

test("rounded 99% shortcuts in neighboring color cells also disqualify an exact match", () => {
  const target = mix([0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 3]);
  const shortcut = compress([0, 0, 0, 0, 1, 1, 1, 1, 2, 7]);
  assert.equal(shortcut.length, 6);
  assert.equal(replay({ color: target }, shortcut).rating, 99);
  assert.equal(dyeRecipe(target), undefined);
});

test("the offline dye index returns replayable tap witnesses for reviewed colors", () => {
  const reviewed = JSON.parse(readFileSync("tests/stroke-candidates.json"));
  for (const target of reviewed) {
    const r = dyeRecipe(target.color);
    assert(r, target.id);
    assert(
      r.steps.length >= strokeWindow.min && r.steps.length <= strokeWindow.max,
    );
    const result = replay(
      target,
      r.steps.map((i) => [i, false]),
    );
    assert.equal(result.color, r.color);
    assert.equal(result.rating, r.score);
    assert(eligible(r.score));
  }
});

test("twenty taps are included and callers cannot mutate the shared index", () => {
  const target = "#7EA2D0";
  const r = dyeRecipe(target);
  assert.equal(r.steps.length, 20);
  assert.equal(r.score, 100);
  r.steps.length = 0;
  assert.equal(mix(dyeRecipe(target).steps), target);
});
