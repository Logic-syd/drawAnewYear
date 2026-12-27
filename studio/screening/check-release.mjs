import assert from "node:assert/strict";
import { join } from "node:path";
import { root, write } from "../selection/capture.mjs";
import { read } from "../portrait/cache.mjs";
import { references } from "../understanding/reference.mjs";
import { imagesFor } from "../fabric/protocol.mjs";
import { brief, batch as fixture } from "./fixtures.mjs";
import { sameDress, specified, stability } from "./consistency.mjs";
import { exported } from "./exports.mjs";

const dir = join(root, "web/screening");
const ref = references();
function check(n, sources) {
  const batch = exported(join(dir, "browser"), n, sources);
  const { metrics, rows } = batch;
  const missed = Object.keys(brief.retain).filter((id) => {
    const g = rows.find((p) => p.id === id)?.p?.garment;
    return !g || !specified(g, ref[id]);
  });
  const extra = rows
    .filter((p) => p.keep && brief.avoid[p.id])
    .map((p) => p.id);
  console.log(
    n,
    "初筛",
    metrics.kept,
    "推荐",
    metrics.ready,
    "暂缓",
    metrics.held,
    "指定衣物漏选",
    missed,
    "反例误收",
    extra,
  );
  return { ...batch, missed, extra };
}
const rounds = [1, 2, 3, 4].map((n) => {
  const sources = imagesFor(n, true).filter(
    ({ split }) => !["control", "gallery"].includes(split),
  );
  const batch = check(n, sources);
  const offline = read(join(dir, "run" + n + ".json"));
  assert.equal(batch.rows.length, 45);
  assert.deepEqual(
    batch.rows
      .filter((p) => p.keep)
      .map((p) => p.id)
      .sort(),
    offline.keep.slice().sort(),
    "离线与实包去留不同",
  );
  return batch;
});
const { rows: extraRows, ...cross } = check(6, fixture(6).images);
const six = extraRows.filter((t) => t.id.startsWith("X"));
assert.equal(six.length, 6);
assert.deepEqual(
  six
    .filter((t) => t.keep)
    .map((t) => t.id)
    .sort(),
  ["X05", "X06"],
);
for (const [id, label, tone] of [
  ["X05", "外衣", "蓝"],
  ["X06", "外袍", "绿"],
]) {
  const p = six.find((t) => t.id === id).p;
  assert(
    p &&
      p.garment.wearer.face[0] < 500 &&
      p.garment.tone === tone &&
      p.garment.label === label,
    id + " 应当选左边女子指定的衣物",
  );
}
const summary = stability(rounds.map((t) => t.rows));
const matches = summary.keep.map((id) => {
  const picks = rounds.map((r) => r.rows.find((t) => t.id === id).p);
  return {
    id,
    ...sameDress(picks),
    answers: picks.map((p) =>
      p
        ? {
            label: p.garment.label,
            color: p.color,
            face: p.garment.wearer.face,
            prompt: p.frame.prompt,
          }
        : null,
    ),
  };
});
const fixed = matches.filter((m) => m.stable).length;
const changed = matches.filter((m) => !m.stable).map((m) => m.id);
console.log(
  "四轮去留一致",
  summary.consistent,
  "/ 45，稳定入选",
  summary.keep.length,
  "，首选一致",
  fixed,
  "变化",
  changed,
);
write(join(dir, "consistency.json"), {
  summary,
  matches,
  fixed,
  changed,
  cross: {
    ...cross,
    answers: extraRows.map(({ id, keep, state, p }) => ({
      id,
      keep,
      state,
      color: p?.color,
      prompt: p?.frame.prompt,
    })),
  },
  rounds: rounds.map(({ rows, ...report }) => report),
});
assert(summary.consistent >= 41 && summary.keep.length >= 16);
assert(fixed >= 0.9 * summary.keep.length, "同人同衣同色系的首选不足九成");
for (const round of [...rounds, cross]) {
  assert.deepEqual(round.extra, []);
  assert.deepEqual(round.missed, []);
}
