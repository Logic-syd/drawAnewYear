import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { root, write } from "../selection/capture.mjs";
import { references } from "../understanding/reference.mjs";
import { specified, stability } from "./consistency.mjs";
import {
  batch,
  brief,
  folds,
  validate,
  decide,
  visual,
  scaled,
} from "./fixtures.mjs";

validate();
const out = join(root, "web/screening");
mkdirSync(out, { recursive: true });
const report = {};
const reference = references();
// These are sensitivity checks on the same recorded observations, never
// additional paintings. Perturb one garment while keeping bystanders fixed.
function shifts(input, index, mode) {
  const steps = [-10, -5, 0, 5, 10];
  const trials = [];
  for (const dx of steps)
    for (const dy of steps) {
      const regions = input.scene.regions.map((g, i) =>
        i !== index
          ? g
          : {
              ...g,
              polygons: g.polygons.map((poly) =>
                poly.map(([x, y]) => [x + dx, y + dy]),
              ),
            },
      );
      const outcome = decide({ ...input, scene: { ...input.scene, regions } });
      trials.push({
        dx,
        dy,
        eligible: outcome.eligible,
        reason: outcome.checks[index].reason,
      });
    }
  write(join(out, mode + "-" + input.id + "-shifts.json"), trials);
  assert(
    trials.every((t) => t.eligible.length === 1 && t.eligible[0] === index),
    mode + " 轮廓轻微偏移后，仍应只保留原来的衣物",
  );
  console.log(
    mode,
    input.id,
    "轻移轮廓",
    trials.length,
    "次，均识别同一件衣物",
  );
}
function check(name, inputs, n) {
  const rows = inputs.map(decide);
  const seen = new Set(rows.map((r) => r.id));
  assert.equal(seen.size, rows.length);
  const keep = rows.filter((r) => r.keep).map((r) => r.id);
  const count = rows.reduce((n, r) => n + r.eligible.length, 0);
  const negatives = Object.keys(n ? brief.avoid : brief.userSkip).filter((id) =>
    seen.has(id),
  );
  const positives = Object.keys(
    n ? brief.retain : { ...brief.strongPositive, ...folds.positive },
  ).filter((id) => seen.has(id));
  const extra = negatives.filter((id) => keep.includes(id)),
    lost = positives.filter((id) => {
      if (!keep.includes(id)) return true;
      if (!n) return false;
      const i = rows.findIndex((r) => r.id === id);
      return !rows[i].eligible.some((j) =>
        specified(inputs[i].scene.regions[j], reference[id]),
      );
    });
  assert.equal(rows.length, n ? (n === 5 ? 24 : 45) : 6);
  const r = {
    keep,
    count,
    extra,
    lost,
    negatives: negatives.length,
    positives: positives.length,
    rows,
  };
  report[name] = r;
  write(join(out, name + ".json"), r);
  console.log(
    name,
    "入选",
    keep.length,
    "/",
    rows.length,
    "幅",
    count,
    "件，反例误收",
    extra.length,
    "/",
    negatives.length,
    "，正例保留",
    positives.length - lost.length,
    "/",
    positives.length,
    lost,
  );
  if (n !== 5) {
    assert.deepEqual(extra, []);
    assert.equal(positives.length, n ? 12 : 2);
    assert.equal(negatives.length, n ? 8 : 2);
    assert.deepEqual(lost, [], name + " 未保留指定人物的目标衣物");
  }
  if (!n) {
    assert.deepEqual(keep.slice().sort(), positives.slice().sort());
    for (const id of Object.keys(brief.strongPositive)) {
      const row = rows.find((r) => r.id === id);
      const source = inputs.find((t) => t.id === id);
      const blue = row.eligible.find((i) => {
        const g = source.scene.regions[i];
        return (
          g.label === "外衣" && g.tone === "蓝" && g.wearer.kind === "女子"
        );
      });
      assert(blue !== undefined, "须保留女子的浅蓝上衣");
      shifts(source, blue, name);
    }
    for (const [id, ref] of Object.entries(folds.positive)) {
      const row = rows.find((r) => r.id === id);
      assert.equal(row.eligible.length, 1, ref.description);
      const [index] = row.eligible;
      const source = inputs.find((t) => t.id === id);
      const g = source.scene.regions[index];
      assert.equal(g.label, ref.label);
      assert.equal(g.tone, ref.tone);
      assert.equal(g.wearer.kind, ref.wearer);
      assert.equal(g.wearer.face[0] < 500 ? "left" : "right", ref.side);
      assert(row.checks[index].folds?.agreement >= 0.6);
      shifts(source, index, name);
    }
  }
}
const { images, responses } = batch(0);
const six = visual(images, responses);
check("base", six, 0);
for (const mode of ["medium", "small"]) check(mode, scaled(six, mode), 0);
for (let n = 1; n <= 5; n++) {
  const { images, responses } = batch(n);
  const input = visual(images, responses);
  // Previous vision mock mixed the desk, skirt and robe in one rectangle.
  // Retain this bad location as a negative control for the same painting.
  if (n === 1) {
    const example = input.find((s) => s.id === "Y10");
    const wearer = { id: 1, kind: "女子", face: [604, 335], cue: "低头的女子" };
    const box = {
      owner: 1,
      wearer,
      layer: "主衣",
      label: "外衣",
      tone: "蓝",
      anchors: [[670, 560]],
      polygons: [
        [
          [330, 360],
          [910, 360],
          [910, 860],
          [330, 860],
        ],
      ],
    };
    const mixed = decide({
      ...example,
      scene: { people: [wearer], regions: [box] },
    });
    assert.equal(mixed.keep, false, "不要从误圈了桌椅和白裙的大框里出题");
    assert.equal(decide(example).keep, true, "正确圈定的蓝袍应入选");
  }
  check("run" + n, input, n);
}
const results = stability([1, 2, 3, 4].map((n) => report["run" + n].rows));
const { changed, consistent } = results;
console.log("旧画四轮去留一致", consistent, "/ 45，波动", changed);
write(join(out, "summary.json"), {
  changed,
  stability: results,
  groups: Object.fromEntries(
    Object.entries(report).map(([k, { rows, ...v }]) => [k, v]),
  ),
});
assert(consistent >= 41, "四轮去留一致不足 41 幅");
assert(results.keep.length >= 16, "四轮稳定入选不足 16 幅");
