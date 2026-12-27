import assert from "node:assert/strict";
import test from "node:test";
import {
  screenPixels,
  summarizePixels,
} from "../studio/screening/resolution.mjs";

const modes = ["base", "small", "chat"];
function sample(id, original, a, b, c) {
  return {
    n: 12,
    id,
    original,
    wanted: true,
    screens: {
      base: { eligible: a },
      small: { eligible: b },
      chat: { eligible: c },
    },
  };
}
test("清晰度对照分开统计整幅去留、单件衣物和换回原图后初筛恢复", () => {
  const rows = [
    sample("white", "base", [0], [1], []),
    sample("red", "small", [0], [], []),
    sample("green", "small", [], [], [0]),
    { ...sample("skip", "base", [], [], []), wanted: false },
  ];
  const s = summarizePixels(rows, modes);
  assert.equal(s.controls, 8);
  assert.equal(s.changed, 3);
  assert.equal(s.shifts.length, 4);
  assert.equal(s.baseChecks, 2);
  assert.deepEqual(s.missed, ["12/red", "12/green"]);
  assert.deepEqual(s.recoveries, ["12/red"]);
  assert.deepEqual(
    s.losses.map((t) => t.mode),
    ["chat"],
  );
});
test("对照不允许跨作品、重复计数或省略某一档清晰度", () => {
  const row = sample("a", "base", [], [], []);
  assert.throws(() => summarizePixels([row, row], modes), /重复/);
  delete row.screens.chat;
  assert.throws(() => summarizePixels([row], modes), /缺少/);
  const source = { id: "a", pixels: "one", file: "原图.jpg", scene: {} };
  const other = { ...source, id: "b", pixels: "two" };
  assert.throws(
    () => screenPixels(source, { small: other, base: source }, "base"),
    /跨画/,
  );
  assert.throws(
    () => screenPixels(source, { small: source, base: source }, "base"),
    /重复/,
  );
  assert.throws(
    () => screenPixels(source, { small: source, base: other }, "base"),
    /原轮次/,
  );
});
