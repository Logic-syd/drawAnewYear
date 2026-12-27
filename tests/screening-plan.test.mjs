import test from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { reviewPlan } from "../studio/screening/review-plan.mjs";
import { planExport } from "../studio/screening/plan-export.mjs";
import { rejection } from "../studio/screening/assess.ts";

function vision(kind, reason, disputed = false) {
  const person = { id: 1, kind, disputed };
  return {
    people: [person],
    garments: [
      {
        label: "外衣",
        tone: "蓝",
        owner: 1,
        wearer: person,
        polygons: [[], []],
        screening: { reason },
      },
    ],
    selection: { keep: false, eligible: [], reason },
  };
}
test("补看建议一次最多一件，只读逐件原因，不恢复候选或影响继续制题", () => {
  const v = vision("女子", rejection.separated);
  v.selection.reason = "衣色和背景太接近";
  v.garments.unshift({
    ...v.garments[0],
    screening: { reason: rejection.pale },
  });
  v.garments.push(v.garments[1]);
  const before = structuredClone(v);
  assert.deepEqual(reviewPlan(v), {
    action: "分清上衣与下装",
    index: 1,
    owner: 1,
    reason: rejection.separated,
  });
  assert.deepEqual(v, before);
  v.selection.keep = true;
  assert.equal(reviewPlan(v), undefined);
  v.selection.keep = false;
  v.selection.eligible = [0];
  assert.equal(reviewPlan(v), undefined);
});
test("单人角色分歧须保留成年判断，排除童衣、多人分歧与无色衣料", () => {
  const reason = "角色判断不一致";
  for (const kind of ["男子", "女子"]) {
    const v = vision(kind, reason, true);
    assert.equal(reviewPlan(v)?.action, "核对单人肖像");
    v.people.push({ id: 2, kind: "女子" });
    assert.equal(reviewPlan(v), undefined);
    v.people.pop();
    v.garments[0].tone = "黑";
    assert.equal(reviewPlan(v), undefined);
  }
  for (const kind of ["孩童", "未明"])
    assert.equal(reviewPlan(vision(kind, reason, true)), undefined);
  assert.equal(reviewPlan(vision("女子", reason)), undefined);
  assert.equal(
    reviewPlan(vision("女子", rejection.separated, true)),
    undefined,
  );
  assert.equal(reviewPlan(vision("女子", rejection.ground)), undefined);
});
test("工坊完整包核对跳过清单和具体衣物，推荐包与错配清单不能冒充", () => {
  const v = vision("女子", rejection.separated);
  const source = "古画.jpg";
  const raw = (data) => strToU8(JSON.stringify(data));
  const manifest = {
    version: "1.2",
    items: [
      { source, folder: "0004", state: "skipped", selection: v.selection },
    ],
  };
  const archive = (name) =>
    zipSync({
      "screening.json": raw(manifest),
      "0004/analysis.json": raw({ source: name, vision: v }),
    });
  const result = planExport(archive(source));
  assert.equal(result.skipped, 1);
  assert.equal(result.suggestions[0].source, source);
  assert.throws(() => planExport(archive("另一幅.jpg")), /不一致/);
  assert.throws(
    () => planExport(zipSync({ "palette.json": raw([]) })),
    /完整包/,
  );
  manifest.items.push(manifest.items[0]);
  assert.throws(() => planExport(archive(source)), /重复/);
});
