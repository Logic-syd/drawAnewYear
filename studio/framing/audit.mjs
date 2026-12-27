import { read, fingerprint, dataDir } from "../portrait/cache.mjs";
import { stability } from "../understanding/stability.mjs";
import {
  protocol,
  measure,
  screens,
  ringMargin,
  validFocus,
  protectedFace,
} from "./metrics.mjs";
import { isDeepStrictEqual } from "node:util";

const crowns = read(
  new URL("../../tests/framing/crowns.json", import.meta.url),
);
const original = read(new URL("reference.json", dataDir)).cases;
const { minimums: min, totals } = protocol;
export function checkInputs(rounds) {
  if (rounds.length !== 2) throw Error("必须完整回放两轮");
  for (const [k, { human, ...result }] of rounds.entries()) {
    if (fingerprint(JSON.stringify(result)) !== protocol.inputs[k])
      throw Error(
        "第" + (k + 1) + "轮与 0.8 基线不符，请检查输入，不能改用其它轮次",
      );
  }
  // Match 0.8's on-disk interchange format. Its unlabelled optional
  // notes are undefined in memory and absent in the reference JSON.
  const stat = stability(...JSON.parse(JSON.stringify(rounds)));
  if (!stat.passed) throw Error("0.8 回归失败 " + stat.blockers.join("、"));
  return stat;
}

// Crop *every* predicted region first. The strategy never gets ground truth,
// a title, an ID or the old hand-picked crop. Keep indices including children.
function plan(r, choose) {
  const samples = new Map(r.items.map((p) => [p.garment.index, p.sample]));
  const old = r.items[0]?.focus ?? [0, 0, ...r.size];
  if (r.items.some((p) => !isDeepStrictEqual(old, p.focus)))
    throw Error("0.8 取景记录不一致");
  return r.regions.map(({ polygons, wearer, anchors }, index) =>
    choose
      ? choose(
          structuredClone({
            size: r.size,
            polygons,
            face: wearer.face,
            faces: r.people.map((p) => p.face),
            anchors,
            sample: samples.get(index),
          }),
        )
      : old,
  );
}
function examine(r, choose) {
  const focuses = plan(r, choose);
  const markers = r.items
    .filter((p) => p.usable)
    .map((p) => {
      const focus = focuses[p.garment.index];
      const margin = Math.min(
        ...screens.map((f) => ringMargin(r.size, focus, p.sample, f)),
      );
      const safe =
        margin >= min.markerMargin &&
        !p.notes.length &&
        p.recipe.length >= 7 &&
        p.recipe.length <= 20 &&
        p.score >= 99;
      // Engineering check only. It also covers objects without a reference.
      const g = r.regions[p.garment.index];
      const preserves =
        validFocus(r.size, focus) &&
        protectedFace(r.size, focus, g.wearer.face) &&
        g.polygons.flat().every(([u, v]) => {
          const [x, y, w, h] = focus;
          const a = (u * r.size[0]) / 1000,
            b = (v * r.size[1]) / 1000;
          return a >= x && a <= x + w && b >= y && b <= y + h;
        });
      const legible = measure(r.size, focus, g.polygons, g.wearer.face).pass;
      return {
        pass: safe,
        preserves,
        legible,
        primary: p.primary,
        focus,
        sample: p.sample,
        margin,
        index: p.garment.index,
      };
    });
  const targets = r.targets.map((t, i) => {
    const g = r.regions[t.index],
      ref = r.ref.targets[i];
    const key = r.id + "-" + i;
    const base = { key, main: t.main, piece: t.piece };
    if (
      !g ||
      !r.roles.targets[i] ||
      t.layer === false ||
      g.owner !== r.persons[t.person].id
    )
      return { ...base, pass: false, errors: ["人物或衣物未通过识别"] };
    const focus = focuses[t.index];
    const cue = t.main ? original[r.id]?.cue : undefined;
    const check = measure(
      r.size,
      focus,
      ref.polygons,
      r.ref.people[t.person].face,
      cue,
    );
    const prompt = g.wearer.cue + "身上的" + g.label;
    return { ...base, ...check, focus, prompt };
  });
  const main = targets.filter((t) => t.main);
  return {
    id: r.id,
    title: r.title,
    size: r.size,
    split: r.split,
    multi: r.ref.people.length > 1,
    small: !!original[r.id]?.cue,
    targets,
    markers,
    pass: main.length > 0 && main.every((t) => t.pass),
    unframed: focuses.filter((f) => !validFocus(r.size, f)).length,
  };
}

export function paired(pairs) {
  const total = pairs.length;
  const first = pairs.filter(([a]) => a.pass).length;
  const second = pairs.filter(([, b]) => b.pass).length;
  const count = pairs.filter(([a, b]) => a.pass && b.pass).length;
  return { first, second, count, total };
}
export function compare(rounds, choose) {
  const pairs = rounds[0].rows.map((r, i) => [
    examine(r, choose),
    examine(rounds[1].rows[i], choose),
  ]);
  const garments = pairs.flatMap(([a, b]) =>
    a.targets.map((t, i) => [t, b.targets[i]]),
  );
  const counts = {
    paintings: paired(pairs),
    targets: paired(garments),
    multi: paired(pairs.filter(([a]) => a.multi)),
    small: paired(pairs.filter(([a]) => a.small)),
    development: paired(pairs.filter(([a]) => a.split === "development")),
    holdout: paired(pairs.filter(([a]) => a.split === "holdout")),
  };
  const markers = [0, 1].map((k) => {
    const records = pairs.flatMap((p) => p[k].markers);
    return {
      count: records.filter((m) => m.pass).length,
      total: records.length,
      preserved: records.filter((m) => m.preserves).length,
      smallPrimary: records.filter((m) => m.primary && !m.legible).length,
      smallAlternate: records.filter((m) => !m.primary && !m.legible).length,
    };
  });
  const blockers = [];
  // Secondary annotations refer only to the first reference wearer.
  // Stored y is the highest head ornament minus 8 per mille of extra paper.
  const cropped = [],
    tight = [];
  for (const [a, b] of pairs) {
    if (!Number.isInteger(crowns[a.id])) throw Error("缺少头饰参照 " + a.id);
    for (const [turn, r] of [a, b].entries())
      for (const t of r.targets) {
        if (!t.main || !validFocus(r.size, t.focus)) continue;
        const delta = (t.focus[1] * 1000) / r.size[1] - crowns[a.id];
        if (delta > 0)
          (delta > 8 ? cropped : tight).push({
            key: t.key,
            turn: turn + 1,
            delta,
          });
      }
  }
  if (markers.some((m) => m.smallPrimary)) blockers.push("首选在小屏显示不足");
  if (markers.some((m) => m.preserved !== m.total))
    blockers.push("候选未完整保留预测衣物和脸部余量");
  if (cropped.length) blockers.push("裁切主角头饰");
  for (const [key, name] of Object.entries({
    paintings: "整幅主衣物",
    targets: "全部指定衣物",
    multi: "多人画",
    small: "小人物",
  })) {
    if (counts[key].total !== totals[key] || counts[key].count < min[key])
      blockers.push(name + "未达标");
  }
  if (pairs.flat().some((r) => r.unframed)) blockers.push("存在无效裁框");
  if (
    markers.some(
      (m) => m.count !== totals.markers || m.total !== totals.markers,
    )
  )
    blockers.push("白圈、配方或候选数未通过");
  return { counts, markers, crowns: { cropped, tight }, blockers, pairs };
}

export function regressions(before, after) {
  return before.pairs.flatMap(([a, b], i) => {
    const [x, y] = after.pairs[i];
    if (a.id !== x.id || b.id !== y.id) throw Error("画作顺序不符");
    return [a, b].flatMap((r, k) =>
      r.pass && ![x, y][k].pass ? [r.id + " 第" + (k + 1) + "轮"] : [],
    );
  });
}
