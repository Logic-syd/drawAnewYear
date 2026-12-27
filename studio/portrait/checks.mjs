import { parse } from "../vision.mjs";
import { garmentDyes } from "../garmentDyes.ts";
import { planDyes, usableDye } from "../palette.ts";
import { reviewDyes } from "../wardrobe.ts";
import { hex } from "../analyze.ts";
import {
  pigments,
  eligible,
  lab,
  score,
  strokeWindow,
} from "../../src/core.ts";
import { analyzeBatch, mixtures, replay } from "../strokeCheck.mjs";

export function checkInventory(sources, ref) {
  const unique = (key) => new Set(sources.map((s) => s[key])).size === 30;
  if (
    sources.length !== 30 ||
    Object.keys(ref.cases).length !== 30 ||
    !unique("id") ||
    !unique("pixels") ||
    !unique("sha256") ||
    ref.groups.length !== 6 ||
    ref.groups.some((_, i) => sources.filter((s) => s.group === i).length !== 5)
  )
    throw Error("组别缺失或样本重复");
  for (const { id, group, size } of sources) {
    const row = ref.cases[id];
    if (
      !row?.note ||
      !size.every(Number.isInteger) ||
      (group === 5) !== !row.targets.length ||
      (row.targets.length && !row.person) ||
      (group === 3 && !row.cue)
    )
      throw Error(id + " 参照缺失");
    for (const t of row.targets) {
      if (
        !t.piece ||
        !t.tones.length ||
        !t.labels.length ||
        !t.polygons.length ||
        t.polygons.some(
          (poly) =>
            poly.length < 3 ||
            poly.some(
              (p) =>
                p.length !== 2 ||
                !p.every((x) => Number.isInteger(x) && x >= 0 && x <= 1000),
            ),
        )
      )
        throw Error(id + " 衣物标注无效");
    }
  }
}

function inside(poly, x, y) {
  let ok = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [u, v] = poly[i],
      [a, b] = poly[j];
    if (v > y !== b > y && x < u + ((a - u) * (y - v)) / (b - v)) ok = !ok;
  }
  return ok;
}
export function contains(polygons, x, y) {
  return polygons.some((p) => inside(p, x, y));
}
function normalized(src, [x, y]) {
  return [(1000 * (x + 0.5)) / src.width, (1000 * (y + 0.5)) / src.height];
}
function inView([x, y, w, h], [u, v]) {
  return u >= x && u < x + w && v >= y && v < y + h;
}
function validFocus(src, f) {
  return (
    Array.isArray(f) &&
    f.length === 4 &&
    f.every(Number.isInteger) &&
    f[0] >= 0 &&
    f[1] >= 0 &&
    f[2] > 0 &&
    f[3] > 0 &&
    f[0] + f[2] <= src.width &&
    f[1] + f[3] <= src.height
  );
}

// Match regions independently of the predicted label. The loose reference
// outlines localize a garment, they are not pixel-level segmentation truth.
export function overlap(a, b) {
  let union = 0,
    both = 0;
  for (let y = 5; y < 1000; y += 10)
    for (let x = 5; x < 1000; x += 10) {
      const l = contains(a, x, y),
        r = contains(b, x, y);
      if (l || r) union++;
      if (l && r) both++;
    }
  return union ? both / union : 0;
}
const matches = (region, target) =>
  target.labels.includes(region.label) && target.tones.includes(region.tone);
export function predict(source, cached) {
  const { src, file, size, id } = source;
  if (!cached || cached.error)
    return {
      regions: [],
      items: [],
      error: cached?.error ?? "缺少同请求识别记录",
    };
  const regions = parse(cached.content);
  const items = reviewDyes(file, size, garmentDyes(src, regions)).map((s) => ({
    ...s,
    source: file,
    folder: id,
  }));
  const primary = planDyes(items)[0];
  return { regions, items, primary: primary?.garment.index };
}

export function checkPick(src, p, proof) {
  const [x, y] = p.sample,
    notes = [];
  const valid =
    [x, y].every(Number.isInteger) &&
    inView([0, 0, src.width, src.height], [x, y]);
  if (!valid || hex(src.data, 4 * (y * src.width + x)) !== p.color)
    notes.push("原色与底图像素不符");
  if (!validFocus(src, p.focus) || !inView(p.focus, p.sample))
    notes.push("题面越界或未包含取色点");
  if (!contains(p.garment.polygons, ...normalized(src, p.sample)))
    notes.push("白圈中心在模型轮廓外");
  const steps = p.recipe.map((name) => pigments.indexOf(name));
  if (
    !proof ||
    proof.color !== p.color ||
    !proof.passed ||
    eligible(proof.earlyBest)
  )
    notes.push("存在前六笔捷径或无达标证据");
  if (
    steps.length < strokeWindow.min ||
    steps.length > strokeWindow.max ||
    steps.includes(-1)
  )
    notes.push("配方笔数或颜料有误");
  else {
    const result = replay(
      p,
      steps.map((i) => [i, false]),
    );
    if (
      !eligible(result.rating) ||
      result.rating !== p.score ||
      result.color !== p.mixed
    )
      notes.push("游戏回放不一致");
  }
  return notes;
}

// The production ranking has already run. References below are read only
// after selecting the primary. Do not repair the prediction with these labels.
export function evaluate(source, ref, pred, proofs) {
  const { id, group, title, src, size } = source,
    { targets, cue } = ref;
  const hold = !targets.length;
  const regions = pred.regions.map(({ label, tone, polygons }, index) => ({
    index,
    label,
    tone,
    ious: targets.map((t) => overlap(polygons, t.polygons)),
  }));
  const items = pred.items.map((p) => {
    const g = p.garment,
      point = normalized(src, p.sample);
    const target = targets.findIndex(
      (t, k) =>
        matches(g, t) &&
        regions[g.index].ious[k] >= 0.2 &&
        contains(t.polygons, ...point),
    );
    const proof = proofs.get(p.color);
    const notes = checkPick(src, p, proof);
    return {
      ...p,
      primary: g.index === pred.primary,
      usable: usableDye(p),
      target,
      notes,
      earlyBest: proof?.earlyBest,
      shortestTap: proof?.tapCount,
    };
  });
  const pick = items.find((p) => p.primary);
  const checks = targets.map((t, i) => {
    const region = regions.filter((g) => g.ious[i] >= 0.2);
    return {
      piece: t.piece,
      located: region.length > 0,
      classified: region.some((g) => t.labels.includes(g.label)),
      found: region.some((g) => matches(g, t)),
      ready: items.some((p) => p.usable && p.target === i && !p.notes.length),
    };
  });
  const issues = [];
  if (pred.error) issues.push(pred.error);
  if (hold) {
    if (pick) issues.push("按初审约定需复核，工坊仍给出首选");
  } else {
    if (!pick) issues.push("缺少可用首选");
    else if (pick.target === -1) {
      const match = items.find(
        (p) => p.target >= 0 && p.usable && !p.notes.length,
      );
      issues.push(
        match
          ? "目标在备选里 · " + targets[match.target].piece
          : "首选未命中参照衣物、色系或区域",
      );
    }
    for (const c of checks) {
      if (!c.found) issues.push("未识别预期衣物 · " + c.piece);
      else if (!c.ready) issues.push("无可用取色 · " + c.piece);
    }
  }
  let crop = null;
  if (cue) {
    const [x, y] = cue.map((a, i) => (a * size[i]) / 1000);
    crop =
      !!pick &&
      validFocus(src, pick.focus) &&
      inView(pick.focus, [x, y]) &&
      pick.focus[2] * pick.focus[3] < src.width * src.height;
    if (!crop) issues.push("尚未放大人物并保留头部线索");
  }
  for (const p of items)
    for (const note of p.notes) issues.push(p.color + " · " + note);
  return {
    id,
    title,
    group,
    size,
    hold,
    reference: ref,
    regions,
    checks,
    items,
    crop,
    issues,
    error: pred.error ?? null,
    status: pred.error
      ? "missing"
      : items.some((p) => p.notes.length)
        ? "error"
        : issues.length
          ? "review"
          : hold
            ? "held"
            : "ok",
  };
}
// Six gestures can deposit at most twelve units. Exhaust every opening
// mixture, then check the supplied 7–20 tap witnesses through Game itself.
// Full mode additionally searches for the shortest all-tap solution.
export function openingProof(colors) {
  const results = colors.map((color) => ({ color, earlyBest: 0 }));
  let early = 0;
  for (const { contacts, hex } of mixtures(2 * (strokeWindow.min - 1))) {
    if (contacts >= strokeWindow.min) continue;
    early++;
    for (const row of results)
      row.earlyBest = Math.max(row.earlyBest, score(row.color, hex));
  }
  for (const row of results) row.passed = !eligible(row.earlyBest);
  return { early, results };
}
export function auditPredictions(sources, ref, preds, full = false) {
  const colors = [
    ...new Set(preds.flatMap((p) => p.items.map((s) => s.color))),
  ];
  const proof = !colors.length
    ? { total: 0, early: 0, results: [] }
    : full
      ? analyzeBatch(colors.map((color) => ({ id: color, color })))
      : openingProof(colors);
  const proofs = new Map(proof.results.map((p) => [p.color, p]));
  const rows = sources.map((source, i) =>
    evaluate(source, ref.cases[source.id], preds[i], proofs),
  );
  return { rows, proof };
}

export function metricsFor(rows) {
  const items = rows.flatMap((r) => r.items),
    targets = rows.flatMap((r) => r.checks);
  const metric = (label, all, test, target) => {
    const count = all.filter(test).length,
      total = all.length;
    return {
      label,
      count,
      total,
      target,
      passed: total && target != null ? 100 * count >= target * total : null,
    };
  };
  return {
    first: metric("首次识别完整", rows, (r) => !r.error && !r.recovered, null),
    complete: metric("补测后记录完整", rows, (r) => !r.error, 100),
    located: metric("参照位置有重叠", targets, (t) => t.located, null),
    type: metric("位置与衣类相符", targets, (t) => t.classified, 90),
    found: metric("位置、衣类和色系相符", targets, (t) => t.found, 90),
    ready: metric("参照衣物有可用色", targets, (t) => t.ready, 80),
    primary: metric(
      "首选命中参照",
      rows.filter((r) => !r.hold),
      (r) => r.items.some((p) => p.primary && p.target >= 0 && !p.notes.length),
      85,
    ),
    crop: metric(
      "近景保留头部",
      rows.filter((r) => r.crop !== null),
      (r) => r.crop,
      null,
    ),
    held: metric(
      "按初审暂缓",
      rows.filter((r) => r.hold),
      (r) => r.status === "held",
      null,
    ),
    hard: metric("像素、轮廓与回放", items, (p) => !p.notes.length, 100),
  };
}

// Four distinct lightness ranks on the same cloth, never invented RGB values.
export function swatchChoices(src, polygons, color) {
  const found = new Map();
  for (let v = 2; v < 1000; v += 5)
    for (let u = 2; u < 1000; u += 5) {
      if (!contains(polygons, u, v)) continue;
      const x = Math.floor((u * src.width) / 1000),
        y = Math.floor((v * src.height) / 1000);
      const c = hex(src.data, 4 * (y * src.width + x));
      if (c !== color && !found.has(c)) found.set(c, lab(c)[0]);
    }
  const colors = [...found.keys()].sort((a, b) => found.get(a) - found.get(b));
  if (colors.length < 4) throw Error("参照衣物中的有效色票不足");
  return [
    color,
    ...[0.15, 0.38, 0.62, 0.85].map(
      (q, i) => colors[i + Math.round(q * (colors.length - 4))],
    ),
  ];
}
export function makeTrials(sources, rows) {
  return rows.flatMap((row, i) => {
    if (row.hold || row.error) return [];
    const { reference, id, title, size } = row,
      { image, src } = sources[i];
    return reference.targets.flatMap((target, k) => {
      const p = row.items.find(
        (p) => p.target === k && p.usable && !p.notes.length,
      );
      if (!p) return [];
      const { focus, sample } = p,
        polygons = target.polygons;
      const prompt =
        "请点出" + reference.person + "的" + target.piece.slice(2) + "。";
      return [
        {
          id: id + "-" + k,
          title,
          prompt,
          image,
          size,
          focus,
          sample,
          polygons,
          colors: swatchChoices(src, polygons, p.color),
        },
      ];
    });
  });
}

export function summaryOf({ version, challengeVersion, rows, metrics, judge }) {
  return {
    version,
    challengeVersion,
    metrics,
    rows: rows.map((r) => {
      const p = r.items.find((s) => s.primary);
      return {
        id: r.id,
        status: r.status,
        primary: p?.color ?? null,
        matches: !!p && p.target >= 0 && !p.notes.length,
        crop: r.crop,
        recovered: !!r.recovered,
        sample: p?.sample ?? null,
        focus: p?.focus ?? null,
        piece: p ? (p.garment.tone ?? "") + p.garment.label : null,
        issues: r.issues,
        checks: r.checks.map(({ found, ready }) => ({ found, ready })),
      };
    }),
    judge: judge.cases.map(({ id, decision, actual }) => ({
      id,
      ok: actual === decision,
    })),
  };
}
export function compare(before, result) {
  const after = summaryOf(result);
  if (
    before.version !== after.version ||
    before.challengeVersion !== after.challengeVersion ||
    before.rows.length !== after.rows.length ||
    before.judge.length !== after.judge.length
  )
    throw Error("样本或评分依据已变，请在同版测试集上重跑基线");
  const regressions = [],
    improvements = [],
    changes = [];
  function track(id, a, b) {
    if (a && !b) regressions.push(id);
    if (b && !a) improvements.push(id);
  }
  for (const row of after.rows) {
    const old = before.rows.find((r) => r.id === row.id);
    if (!old || old.checks.length !== row.checks.length)
      throw Error("基线画号不符");
    track(
      row.id,
      ["ok", "held"].includes(old.status),
      ["ok", "held"].includes(row.status),
    );
    track(row.id + " 首选", old.matches, row.matches);
    if (row.crop !== null) track(row.id + " 取景", old.crop, row.crop);
    track(row.id + " 首轮", !old.recovered, !row.recovered);
    row.checks.forEach((c, i) => {
      track(row.id + " 识别 " + (i + 1), old.checks[i].found, c.found);
      track(row.id + " 取色 " + (i + 1), old.checks[i].ready, c.ready);
    });
    if (JSON.stringify(old) !== JSON.stringify(row))
      changes.push({ before: old, after: row });
  }
  for (const row of after.judge) {
    const old = before.judge.find((o) => o.id === row.id);
    if (!old) throw Error("验题版本不符");
    track("验题 " + row.id, old.ok, row.ok);
  }
  return { metrics: before.metrics, changes, regressions, improvements };
}
