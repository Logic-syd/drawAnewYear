import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mix, score, strokeWindow } from "../src/core.ts";
const { paintings, pending } = JSON.parse(
  readFileSync(
    new URL("../studio/mama-qing-picks.json", import.meta.url),
    "utf8",
  ),
);

test("妈妈的新衣 · 首批清单区分候选和待考，后续供图可省略年代与出处", () => {
  const files = new Set();
  for (const art of [...paintings, ...pending]) {
    assert.match(art.source.sha256, /^[a-f0-9]{64}$/);
    assert(!files.has(art.source.sha256));
    files.add(art.source.sha256);
  }
  for (const art of pending) assert(!art.topics);
  for (const art of paintings) {
    if (art.source.period) assert(!/民国|现代/.test(art.source.period));
    if (art.source.url) assert.match(art.source.url, /^https?:\/\//);
    assert(art.topics.length);
  }
});
test("妈妈的新衣 · 所有候选题的取色点都在题面内，配方可在游戏中重放", () => {
  const ids = new Set();
  for (const art of paintings)
    for (const t of art.topics) {
      assert(!ids.has(t.id));
      ids.add(t.id);
      const [x, y, w, h] = t.focus,
        [i, j] = t.sample;
      assert(
        x >= 0 &&
          y >= 0 &&
          x <= i &&
          i < x + w &&
          y <= j &&
          j < y + h &&
          x + w <= t.size[0] &&
          y + h <= t.size[1],
      );
      assert(t.earlyBest < 99 && t.tapScore >= 99);
      assert(t.tapCount >= strokeWindow.min && t.tapCount <= strokeWindow.max);
      assert.equal(t.steps.length, t.tapCount);
      assert.equal(score(t.color, mix(t.steps)), t.tapScore);
    }
});
