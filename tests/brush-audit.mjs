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
    reached: 0,
  };
});

function audit(item, steps, original, rating) {
  const { game, dish, target } = item;
  game.retry();
  for (const i of steps) game.add(i);
  game.confirm();
  assert.equal(game.result.rating, rating);
  assert(game.resumeMix());
  const counts = game.counts.slice();
  assert.deepEqual(game.strokesByPigment, counts);
  let reached = false;
  for (let i = 0; i < pigments.length; i++) {
    const expected = mix([...steps, i]);
    const after = counts.with(i, counts[i] + 1);
    for (const travel of [0, 54, 120]) {
      dish.selected = i;
      dish.begin({ x: 161, y: 101 });
      if (travel) dish.move({ x: 161 + travel, y: 101 });
      assert.equal(game.mixed, expected);
      assert.deepEqual(game.counts, after);
      assert.deepEqual(game.strokesByPigment, after);
      dish.end(true);
      assert.equal(game.mixed, original);
      assert.deepEqual(game.counts, counts);
      assert.deepEqual(game.strokesByPigment, counts);
    }
    if (score(target, expected) >= 99) reached = true;
  }
  item.n++;
  if (reached) item.reached++;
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
const rows = batch.map(({ id, n, reached }) => ({ id, n, reached }));
console.table(rows);
assert.equal(checked, 1078572);
assert.equal(rows.length, 35);
assert(rows.every((r) => r.n > 0));
const total = rows.reduce((s, x) => s + x.n, 0);
const reached = rows.reduce((s, x) => s + x.reached, 0);
assert.deepEqual([total, reached], [13448, 2669]);
console.log(
  "7～17 笔组合",
  checked,
  "差一点",
  total,
  "点、短划或长划再添一笔可达标",
  reached,
);
console.log("混色和取消操作均通过", total * pigments.length * 3, "组");
