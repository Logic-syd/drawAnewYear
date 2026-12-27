// Deliberately separate from npm test. Rebuild the near-miss population
// from the public 35 targets, rather than loading any saved game or API file.
import assert from "node:assert/strict";
import { season } from "../cloak/season.mjs";
import { mixtures } from "../studio/strokeCheck.mjs";
import { SeasonRound } from "../src/seasonRound.ts";
import { lab, score, mix, pigments } from "../src/core.ts";
import { Mixing } from "../src/mixing.ts";

const batch = season.map((art) => {
  const game = new SeasonRound({ read: () => "", write: () => {} }, [art]);
  const target = art.parts[0].color;
  return {
    id: art.id,
    game,
    dish: new Mixing(game),
    target,
    point: lab(target),
    n: 0,
    light: 0,
    drag: 0,
    either: 0,
  };
});

function audit(item, steps, original, rating) {
  const { game, dish, target } = item;
  game.retry();
  for (const i of steps) game.add(i);
  game.confirm();
  assert.equal(game.result.rating, rating);
  assert(game.resumeMix());
  let reached = false;
  for (const d of [1, 4]) {
    // Scale all existing quantities up fourfold for the quarter-dose
    // reference. The reference mixer accepts integer contacts only.
    const base = d === 4 ? steps.flatMap((i) => [i, i, i, i]) : steps;
    let hit = false;
    for (let i = 0; i < pigments.length; i++) {
      dish.selected = i;
      dish.begin({ x: 161, y: 101 });
      if (d === 1) dish.move({ x: 281, y: 101 });
      const expected = mix([...base, i]);
      assert.equal(game.mixed, expected);
      if (score(target, game.mixed) >= 99) hit = true;
      dish.end(true);
      assert.equal(game.mixed, original);
      assert.equal(
        game.strokesByPigment.reduce((a, b) => a + b),
        steps.length,
      );
    }
    if (hit) {
      reached = true;
      item[d === 4 ? "light" : "drag"]++;
    }
  }
  item.n++;
  if (reached) item.either++;
}

let checked = 0;
for (const { hex, steps } of mixtures(17)) {
  if (steps.length < 7) continue;
  checked++;
  const [l, a, b] = lab(hex);
  for (const item of batch) {
    // Larger OKLab lightness differences alone already imply a score <98.
    if (Math.abs(l - item.point[0]) > 0.012) continue;
    if (
      Math.abs(a - item.point[1]) > 0.012 ||
      Math.abs(b - item.point[2]) > 0.012
    )
      continue;
    const rating = score(item.target, hex);
    if (rating >= 98 && rating < 99) audit(item, steps, hex, rating);
  }
}
const rows = batch.map(({ id, n, light, drag, either }) => ({
  id,
  n,
  light,
  drag,
  either,
}));
console.table(rows);
assert.equal(rows.length, 35);
assert(rows.every((r) => r.n > 0));
const totals = ["n", "light", "drag", "either"].map((key) =>
  rows.reduce((s, x) => s + x[key], 0),
);
assert.deepEqual(totals, [13448, 3728, 2669, 5003]);
console.log(
  "7～17 笔组合",
  checked,
  "差一点",
  totals[0],
  "再试一次轻点可达标",
  totals[1],
  "长划可达标",
  totals[2],
  "至少一种能达标",
  totals[3],
);
console.log("混色和取消操作均通过", totals[0] * pigments.length * 2, "组");
