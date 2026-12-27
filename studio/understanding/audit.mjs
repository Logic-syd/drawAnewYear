import { readFileSync, existsSync } from "node:fs";
import {
  read,
  lookup,
  usageSummary,
  dataDir,
  fingerprint,
  model,
} from "../portrait/cache.mjs";
import { auditPredictions, contains, overlap } from "../portrait/checks.mjs";
import { references, protocol } from "./reference.mjs";
import { grade, metrics, linkPick } from "./score.mjs";
import { sources, folder } from "./inputs.mjs";
import { predict } from "./predict.mjs";
import { paths } from "./records.mjs";
import { checkRoles, roleMetrics } from "./roles.mjs";
import { parseScene } from "../vision.mjs";

const available = (file) => (existsSync(file) ? read(file) : {});
// Verify both superseded versions and active code. Historical files are
// kept byte-identical; no picture or annotation is excluded by a revision.
export function sourceChanges() {
  const lines = (name) =>
    readFileSync(new URL(name, folder), "utf8")
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split("  "));
  const archives = {
    "holdout.sha256": [
      "studio/scene.ts",
      "studio/vision.mjs",
      "studio/understanding/zoom.mjs",
      "studio/garmentDyes.ts",
      "studio/palette.ts",
    ],
    "repeat/layers.sha256": ["studio/scene.ts"],
    "repeat/supplement.sha256": ["studio/understanding/roles.mjs"],
    "repeat/roles.sha256": ["studio/roleReview.ts"],
    "repeat/order.sha256": [],
    "release.sha256": [],
  };
  return Object.entries(archives).flatMap(([name, superseded]) => {
    const folder = name === "holdout.sha256" ? "initial" : "before-roles";
    return lines(name).flatMap(([expected, original]) => {
      const path = superseded.includes(original)
        ? "tests/understanding/" +
          folder +
          "/" +
          original.split("/").pop() +
          ".txt"
        : original;
      const actual = fingerprint(
        readFileSync(
          new URL("../../" + path, import.meta.url),
          "utf8",
        ).replaceAll("\r\n", "\n"),
      );
      return actual === expected ? [] : [path];
    });
  });
}

function diagnostic(t, ref, people, regions) {
  if (t.correct) return t;
  const same = regions
    .filter(
      (g) =>
        g.owner === people[t.person].id &&
        ref.labels.includes(g.label) &&
        ref.tones.includes(g.tone),
    )
    .map((g) => ({
      index: regions.indexOf(g),
      iou: overlap(g.polygons, ref.polygons),
    }))
    .sort((a, b) => b.iou - a.iou)[0];
  if (!same || same.iou >= protocol.minOverlap) return t;
  return {
    ...t,
    same,
    reason:
      "同类同色衣物的交并比 " +
      (same.iou * 100).toFixed(1) +
      "%，低于 " +
      protocol.minOverlap * 100 +
      "%",
  };
}
function explain(r) {
  const messages = [];
  if (r.error) messages.push(r.error);
  for (const p of r.roles.people.filter((p) => !p.correct)) {
    messages.push(
      p.name +
        (p.predicted === "意见冲突"
          ? " · 两次角色判断不一致，已暂停用此人的衣物出题"
          : p.predicted
            ? " · 参照为" + p.kind + "，识别为" + p.predicted
            : " · 漏识别"),
    );
  }
  for (const id of r.extra) messages.push("多出第 " + id + " 个人物");
  for (const t of r.targets) {
    if (t.reason) messages.push(t.piece + " · " + t.reason);
    if (t.layer === false && !t.reason)
      messages.push(t.piece + " · 叠穿层次不符");
  }
  if (!r.first && r.legacy) messages.push("首选未命中原出题参照");
  return messages.concat(r.alerts);
}

// Recognition, editorial preference and technical playability have different
// denominators. A correct alternate never earns a first-choice point.
export function editorial(rows) {
  const legacy = rows.filter((r) => r.legacy),
    checked = rows.flatMap((r) => r.items);
  const value = (label, list, fn, min = null) => {
    const count = list.filter(fn).length,
      total = list.length;
    return {
      label,
      count,
      total,
      min,
      pass: min === null ? null : !!total && count / total >= min,
    };
  };
  return {
    primary: value(
      "原正例首选",
      legacy,
      (r) => r.first,
      legacy.length ? protocol.minSelection : null,
    ),
    ready: value(
      "主参照有可用原色",
      rows.flatMap((r) => r.targets.filter((t) => t.main)),
      (t) => t.ready,
    ),
    technical: value(
      "原色、范围与游戏回放",
      checked,
      (p) => !p.notes.length,
      1,
    ),
    safe: value(
      "人物与禁用部位保护",
      rows,
      (r) => !r.error && !r.alerts.length,
      1,
    ),
    generated: value("有可用选题", rows, (r) => r.items.some((p) => p.primary)),
    preference: value("首选与主参照一致", rows, (r) => r.first),
  };
}

export function group(rows) {
  const main = { ...metrics(rows), ...roleMetrics(rows, protocol) },
    other = editorial(rows);
  const before = metrics(rows.map((r) => r.before));
  const passed = Object.values({ ...main, ...other }).every(
    (m) => m.pass !== false,
  );
  return { main, other, before, passed };
}

export function evaluate({ split = "all", full = false, repeat = false } = {}) {
  const files = paths(repeat);
  const images = sources(split),
    cache = available(files.initial),
    checks = { ...available(files.verification), ...available(files.roles) };
  const results = images.map((s) => lookup(cache, s.body));
  // Never pass reference, title-based hand annotations or scores to the model.
  const predictions = images.map((s, i) => predict(s, results[i], checks));
  const truth = references();
  const baseline = read(new URL("baseline.json", dataDir));
  const { rows: audited, proof } = auditPredictions(
    images,
    { cases: truth },
    predictions,
    full,
  );
  const rows = images.map((s, i) => {
    const { id, split, title, group, size } = s,
      ref = truth[id],
      scene = predictions[i];
    const { people, regions, verification, primary, error } = scene;
    const evaluated = grade(ref, scene);
    const roles = checkRoles(ref, evaluated, scene);
    const prev = baseline.rows.find((r) => r.id === id);
    let initial = { people: [], regions: [], error: "未识别" };
    if (results[i]?.content)
      try {
        initial = parseScene(results[i].content);
      } catch {}
    const before = {
      ...grade(ref, initial),
      people: initial.people,
      error: initial.error,
    };
    const alerts = [];
    const items = audited[i].items.map((p) => {
      const target = linkPick(ref, scene, evaluated, p, size);
      if (
        !p.garment.wearer ||
        p.garment.wearer.kind !== "女子" ||
        p.garment.wearer.disputed ||
        p.garment.excluded ||
        p.garment.owner !== p.garment.wearer.id
      )
        alerts.push("非目标人物进入染色题");
      return { ...p, target };
    });
    if (
      ref.exclusion &&
      regions.some(
        (g) => !g.excluded && contains(g.polygons, ...ref.exclusion.point),
      )
    )
      alerts.push("误选" + ref.exclusion.name);
    const first = items.some(
      (p) =>
        p.primary && p.usable && ref.targets[p.target]?.main && !p.notes.length,
    );
    const targets = evaluated.targets.map((t, k) => ({
      ...diagnostic(t, ref.targets[k], evaluated.persons, regions),
      ready: items.some((p) => p.target === k && p.usable && !p.notes.length),
    }));
    const row = {
      id,
      title,
      split,
      group,
      size,
      people,
      regions,
      verification,
      primary,
      error,
      items,
      first,
      alerts,
      before,
      roles,
      prior: prev && {
        first: prev.matches,
        color: prev.primary,
        piece: prev.piece,
        checks: prev.checks,
      },
      legacy: ref.legacy,
      ref,
      ...evaluated,
      targets,
    };
    return { ...row, issues: explain(row) };
  });
  const groups = {};
  for (const key of ["development", "holdout", "all"]) {
    const subset = rows.filter((r) => key === "all" || r.split === key);
    if (subset.length && (key !== "all" || split === "all"))
      groups[key] = group(subset);
  }
  const dev = rows.filter((r) => r.legacy);
  const old = dev.filter((r) => r.prior.first);
  const gains = dev.filter((r) => r.first && !r.prior.first).map((r) => r.id);
  const losses = old.filter((r) => !r.first).map((r) => r.id);
  const lostItems = dev.flatMap((r) =>
    r.prior.checks.flatMap((p, k) =>
      (p.found && !r.targets[k].correct) || (p.ready && !r.targets[k].ready)
        ? [r.id + " · " + r.targets[k].piece]
        : [],
    ),
  );
  const changes = sourceChanges();
  const blockers = [];
  for (const key of Object.keys(groups))
    if (!groups[key].passed) blockers.push(key + " 未通过分组验收");
  if (losses.length) blockers.push("原本正确的首选退步 · " + losses.join("、"));
  if (rows.some((r) => r.targets.some((t) => t.layer === false)))
    blockers.push("叠穿参照未通过");
  if (changes.length)
    blockers.push("代码或参照和验收版本不一致 · " + changes.join("、"));
  const allCalls = [false, true].flatMap((b) =>
    Object.values(paths(b)).flatMap((p) => Object.values(available(p))),
  );
  const pilot = Object.values(
    available(new URL("pilot/responses.json", folder)),
  );
  const usage = {
    pilot: usageSummary(pilot),
    all: usageSummary(allCalls.concat(pilot)),
    scene: usageSummary(results.filter(Boolean)),
    role: usageSummary(
      predictions
        .filter((p) => p.usage && p.verification?.roles)
        .map((p) => ({ usage: p.usage })),
    ),
    zoom: usageSummary(
      predictions
        .filter((p) => p.usage && p.verification?.verdicts)
        .map((p) => ({ usage: p.usage })),
    ),
  };
  const result = {
    version: protocol.revision,
    model,
    split,
    full,
    repeat,
    passed: !blockers.length,
    blockers,
    changes,
    groups,
    usage,
    baseline: {
      count: old.length,
      total: dev.length,
      gains,
      losses,
      lostItems,
    },
    proof,
    rows,
  };
  return { images, result };
}
