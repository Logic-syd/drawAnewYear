// A controlled counterfactual, strictly for offline regression. Change the
// layer word and nothing else in the recorded garment. Neither the matrix
// nor the expected answer enters the browser build.
import assert from "node:assert/strict";
import { visual, decide } from "./fixtures.mjs";
import { applyDecisions } from "./decision.ts";
import { garmentDyes, curate } from "./adapter.ts";
import { lead, recommended } from "../fabric/select.ts";
import { reviewDyes } from "../wardrobe.ts";
import { prepareFrames } from "../autoFrame.ts";
import { grade } from "./ten-grade.mjs";

export function changeLayer(n, { images, responses }) {
  const id = "N08";
  const [s] = visual(
    images.filter((t) => t.id === id),
    responses,
  );
  const scene = structuredClone(s.scene);
  const index = scene.regions.findIndex(
    (g) =>
      !g.excluded &&
      g.tone === "绿" &&
      ["上衣", "衣袖"].includes(g.label) &&
      g.wearer.face[0] < 650,
  );
  assert(index >= 0, n + " 缺少待测衣物");
  const layer = scene.regions[index].layer;
  assert(["内搭", "主衣"].includes(layer));
  const other = layer === "内搭" ? "主衣" : "内搭";
  scene.regions[index].layer = other;
  const { checks } = decide({ ...s, scene });
  const regions = applyDecisions(scene, checks);
  const garments = { ...scene, regions };
  const items = reviewDyes(s.file, s.size, garmentDyes(s.src, regions));
  const view = prepareFrames(s.size, garments, items, "0001");
  const p = lead(curate(s.src, garments, view.frames, "0001").swatches);
  const mark = grade(n, { id, p: p && recommended(p) ? p : undefined });
  const passed = mark.status === "hit" && p.garment.index === index;
  return {
    n,
    id,
    layer,
    other,
    index,
    selected: p?.garment.index,
    mark,
    passed,
  };
}
