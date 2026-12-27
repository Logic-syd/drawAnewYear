// Diagnostic only. Identify changes introduced by the local screening
// step while keeping the recorded model observations fixed. No alternate
// image is ever sent to the model or associated with a paid receipt.
import assert from "node:assert/strict";
import { assess } from "./assess.ts";
import { applyDecisions, selection } from "./decision.ts";

export function screenPixels(source, versions, original) {
  const { scene, id, pixels } = source;
  assert.equal(versions[original]?.pixels, pixels, "原轮次底图错误");
  const values = Object.values(versions);
  assert(values.length > 1);
  assert.equal(
    new Set(values.map((t) => t.pixels)).size,
    values.length,
    "对照底图重复",
  );
  const before = JSON.stringify(scene);
  const screens = {};
  for (const [mode, frame] of Object.entries(versions)) {
    assert.equal(frame.id, id, "不能跨画替换像素");
    assert.equal(frame.file, source.file, "画作来源不符");
    const checks = assess(frame.src, scene);
    const { eligible } = selection(applyDecisions(scene, checks));
    const reasons = checks.map((t) => t.reason);
    screens[mode] = { eligible, reasons };
  }
  assert.equal(JSON.stringify(scene), before, "筛画改写了人物或衣物");
  return screens;
}

export function summarizePixels(rows, modes) {
  const shifts = [],
    recoveries = [],
    losses = [],
    missed = [];
  let controls = 0,
    baseChecks = 0;
  const keys = new Set();
  for (const { n, id, original, screens, wanted } of rows) {
    const key = n + "/" + id;
    assert(!keys.has(key), "重复的原图观测");
    keys.add(key);
    assert.deepEqual(
      Object.keys(screens).sort(),
      [...modes].sort(),
      "缺少清晰度对照",
    );
    const a = screens[original].eligible;
    const wasKept = !!a.length;
    if (wanted && !wasKept) {
      missed.push(key);
      if (screens.base.eligible.length) recoveries.push(key);
    }
    for (const mode of modes) {
      if (mode === original) continue;
      controls++;
      const b = screens[mode].eligible;
      const isKept = !!b.length;
      const change = {
        n,
        id,
        original,
        mode,
        from: a,
        to: b,
        keepChanged: wasKept !== isKept,
      };
      if (a.length !== b.length || a.some((x, i) => x !== b[i]))
        shifts.push(change);
      if (original === "base" && wanted && wasKept) {
        baseChecks++;
        if (!isKept) losses.push(change);
      }
    }
  }
  return {
    observations: rows.length,
    controls,
    baseChecks,
    missed,
    recoveries,
    losses,
    shifts,
    changed: shifts.filter((t) => t.keepChanged).length,
  };
}
