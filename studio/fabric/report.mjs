// Static, self-contained. No keys, service URL, source paths or prompts
// beyond the actual game question. Images stay embedded, one copy per scan.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { read, fingerprint } from "../portrait/cache.mjs";
import { root, fileHash, write } from "../selection/capture.mjs";
import {
  imagesFor,
  series,
  out,
  primary,
  protocol,
  lock,
} from "./protocol.mjs";
import { near, spaceBatch } from "./order.ts";
import { questions } from "./screen.ts";
import { rotation, spacingCSV } from "./deck.mjs";
import { packExtras } from "./expanded.mjs";
import { phoneBox } from "../autoFrame.ts";
import { pigments, score } from "../../src/core.ts";
import { replay } from "../strokeCheck.mjs";
import { png } from "../selection/png.mjs";
const result = read(join(out, "acceptance.json"));
assert.equal(lock(), result.selector);
assert(result.passed);
const report = result.report,
  additional = read(join(series(4), "results.json")).additional;
const rows = result.series.map(
  (s) => read(join(series(s.n), "results.json")).rows,
);
const original = imagesFor(1),
  small = imagesFor(4);
// The overview uses the AI preview. Show the real, lossless pixels at the
// exact place where the player is asked to look, including folds and trim.
const patches = [];
const byPixels = new Map();
function detailPatch(src, p) {
  const [x, y] = p.sample;
  const R = 36,
    side = 2 * R + 1;
  const data = Buffer.alloc(side * side * 4);
  const left = Math.max(0, x - R),
    right = Math.min(src.width, x + R + 1);
  for (let j = Math.max(0, y - R); j <= Math.min(src.height - 1, y + R); j++) {
    const start = (j * src.width + left) * 4;
    data.set(
      src.data.subarray(start, start + (right - left) * 4),
      ((j - y + R) * side + (left - x + R)) * 4,
    );
  }
  const at = (R * side + R) * 4;
  assert.equal("#" + data.toString("hex", at, at + 3).toUpperCase(), p.color);
  const sha = fingerprint(data);
  if (!byPixels.has(sha)) {
    byPixels.set(sha, patches.length);
    patches.push(
      "data:image/png;base64," +
        png({ width: side, height: side, data }).toString("base64"),
    );
  }
  return byPixels.get(sha);
}
const catalog = read(join(root, "tests/season-recipes.json")).map((r) => ({
  ...r,
  recipe: r.taps.map((t) => pigments[t]),
}));
const active = read(join(root, "cloak/season/cards.json"));
assert.equal(active.length, 35);
assert(
  active.every((t) =>
    catalog.some((r) => r.id === t.id && r.color === t.parts[0].color),
  ),
);
const findNearest = (id, pick) =>
  catalog
    .filter((t) => t.id !== id)
    .map((t) => ({
      id: t.id,
      title: t.title,
      color: t.color,
      ...near(t, pick),
    }))
    .sort((a, b) => a.distance - b.distance);
function piece(p, src) {
  if (!p) return null;
  const {
    color,
    sample,
    frame: { focus, prompt, areaPercent },
    recipe,
    score,
  } = p;
  return {
    color,
    sample,
    patch: detailPatch(src, p),
    polygons: p.garment.polygons,
    layer: p.garment.layer,
    focus,
    prompt,
    areaPercent,
    recipe,
    score,
    basis: p.fabric?.basis,
    warnings: p.fabric?.reasons ?? [],
    moved: !!p.fabric?.original,
  };
}
function versions(id) {
  return rows.flatMap((data, k) => {
    const row = data.find((t) => t.id === id);
    if (!row) return [];
    const vote = result.series[k].validation.find((v) => v.id === id);
    const prev = result.series[k].changed.find((t) => t.id === id)?.prior;
    const pair = result.comparisons.items.find(
      (t) => t.id === k + 1 + "-" + id,
    );
    const detail = result.detail.rows.find((t) => t.id === k + 1 + "-" + id);
    const panels = result.panels.items.find((t) => t.key === k + 1 + "-" + id);
    const p = primary(row);
    const { src } = (k === 3 ? small : original).find(
      (entry) => entry.id === id,
    );
    assert.deepEqual(row.size, [src.width, src.height]);
    return [
      {
        n: k + 1,
        size: row.size,
        before: piece(row.baseline, src),
        after: piece(p, src),
        ready: row.ready,
        changed: row.changed,
        oldMark: row.before.why,
        newMark: row.selected.why,
        target: row.selected.reference,
        ok: row.representative,
        was: row.before.representative,
        passed: vote.pass,
        oldReason: prev?.reason,
        reason: vote.reason,
        choice: pair?.choice,
        votes: pair?.votes.map((t) => t.answer.reason),
        detail,
        panels,
      },
    ];
  });
}
const cards = original.map((q, i) => {
  const { id, title } = q;
  assert.equal(id, small[i].id);
  const versionsForId = versions(id);
  const next = primary(rows[2][i]);
  const suggestions = next ? findNearest(id, next) : [];
  const first = versionsForId.slice(0, 4);
  const complete = first.every((t) => t.after);
  const same = first.every((t) => t.ok && t.target === first[0].target);
  const worst = complete
    ? Math.min(
        ...first.flatMap((a, k) =>
          first.slice(0, k).map((b) => score(a.after.color, b.after.color)),
        ),
      )
    : undefined;
  const published = catalog.find((t) => t.id === id);
  if (published) {
    // The existing game used the third set of recognition outputs.
    // Reproducing those 35 questions requires every field to match.
    for (const key of ["color", "sample", "score", "recipe"])
      assert.deepEqual(next[key], published[key], id + " " + key);
    assert.deepEqual(next.frame.focus, published.focus);
    const strokes = published.taps.map((t) => [t, false]);
    for (const v of first)
      v.publishedScore = v.after ? replay(v.after, strokes).rating : 0;
  }
  return {
    id,
    title,
    versions: versionsForId,
    original: q.image,
    small: small[i].image,
    new: result.added.includes(id),
    stable: result.stable.includes(id),
    same,
    worst,
    released: catalog.some((t) => t.id === id),
    closest: suggestions[0],
    conflicts: suggestions.filter((t) => t.conflict).map((t) => t.id),
  };
});
// Exploratory use only. Count every held event, then examine the next
// already recorded pass once. No best-of-N answers enter the grading.
const retried = rows.slice(0, 3).flatMap((run, n) =>
  run.flatMap((r, i) => {
    if (!primary(r) || r.ready) return [];
    const next = rows[(n + 1) % 3][i];
    assert.equal(next.id, r.id);
    return [{ id: r.id, ready: next.ready }];
  }),
);
const guidance = {
  L04: "三轮原图都选了玫红长裙，压缩图选了豆绿围裙。这两件都够显眼，也都在预标范围内。游戏保留原来那道长裙题。",
  A01: "这幅画的角色判断在不同轮次间有分歧。遇到身份有争议的人物，先跳过其衣物。",
  A02: "朝服有多层，龙纹密。预标选的是金袍，三轮原图的全画比较都更喜欢蓝外罩。金袍轮廓重合不足的轮次照常判失败。",
  A04: "压缩图把浅色裙褶当成了外袍，手臂上的红色又只识别为一截衣袖。衣物归属和衣名还需要一起核对。",
  A06: "金色上衣选对了。第三轮原图的取色点周围混入纹样，附近同色像素没达到验收线。",
  L15: "褐色取到了，但压缩图把整件外袍叫成了上衣，白圈又落得偏下。只查颜色很难发现这个问题。",
  L27: "画中有几位姿态相近的人。盲审对题干所指的女子有分歧，压缩图的白圈还落在预标区域外。",
  L11: "长裙比上身棕色衣片更大，和周围绢底更容易区分。两次左右互换的全画比较都更喜欢长裙。",
  L29: "上衣的颜色在周围木构上也很常见，粉裙在人物身上更好找。原图第三轮与压缩图的全画比较都更喜欢粉裙。",
  L02: "改选前景女子身上面积更大的上衣。白衣也出现在旁边的人身上，题干要保留人物位置。",
  L21: "原来的取色点藏在桌下，容易和周围木色混在一起。新选的青绿衣袖就在桌边，更容易找到。",
};
for (const c of cards) c.note = guidance[c.id];
const supplemental = additional.map((r, j) => {
  const v = result.series[3].extras[j];
  assert(v.id === r.id);
  return {
    title: r.title,
    kind: r.split,
    prompt: primary(r)?.frame.prompt,
    ready: r.ready,
    pass: v.pass,
    reason: v.reason,
  };
});
const newcomers = cards
  .filter((c) => c.new && !c.released)
  .map((c) => ({
    artworkId: c.id,
    title: c.title,
    ...c.versions[2].after,
  }));
const trial = rotation(catalog, newcomers);
const study = result.alternatives;
const accepted = study.pairs.filter((p) => p.accepted);
const groups = new Map();
const otherPlans = accepted.map((p) => {
  const { id, title, alternate: part } = p;
  const first = p.rounds[2].parts.find((t) => t.primary);
  const card = cards.find((c) => c.id === id);
  assert(
    card?.released &&
      card.stable &&
      first.color === card.versions[2].after.color,
  );
  if (!groups.has(id)) groups.set(id, { id, parts: [first] });
  const group = groups.get(id);
  assert.equal(group.parts[0].reference, first.reference);
  group.parts.push(part);
  if (p.bothMain)
    group.compare = p.rounds[0].parts.map((t) => ({
      label: t.label,
      fullPercent: t.fullPercent,
      area: t.frame.areaPercent,
    }));
  return {
    ...part,
    artworkId: id,
    title,
    questionId: id + "-alt-" + (part.reference + 1),
  };
});
assert.equal(otherPlans.length, study.accepted);
const large = rotation(catalog, [...newcomers, ...otherPlans]);
const secondary = {
  paired: study.paired,
  accepted: study.accepted,
  considered: study.pairs.length,
  votes: study.votes,
  observed: study.observed,
  usd: study.evidence.estimate,
  groups: [...groups.values()].sort((a, b) => b.parts.length - a.parts.length),
  attempts: large.attempts,
  bad: large.bad,
  size: large.size,
  starts: large.starts,
};
const { example, targets, ...shuffle } = trial;
const roster = new Map(targets.map((t) => [t.id, t]));
const evaluation = {
  shuffle,
  secondary,
  panels: {
    main: result.panels.main,
    fresh: result.panels.fresh,
    groups: result.panels.groups,
    worthFollowing: result.panels.worthFollowing,
  },
  base: protocol.baseline,
  limits: protocol.minimums,
  stats: report.stats,
  stable: result.stable,
  all: report.all,
  gained: report.gained,
  lost: report.lost,
  added: result.added,
  original: report.original,
  readyRight: report.readyRight,
  readyTotal: report.readyTotal,
  steps: report.steps,
  fresh: result.fresh.stats[0],
  overall: result.overall,
  preference: result.comparisons.all,
  series: result.series.map((s) => ({
    rates: s.rates,
    spacing: s.spacing,
    png: s.delivery.pixelVerified,
    screens: s.delivery.hardware.map((t) => t.width),
  })),
  cost: {
    previous: result.cost.previous,
    estimate: result.cost.estimate,
    total: result.cost.total,
    requests: result.cost.calls,
    ok: result.cost.ok,
    unpriced: result.cost.unpriced,
  },
  model: protocol.model,
  cards,
  patches,
  supplemental,
  phoneBox,
  reuse: result.series[0].reuse,
  stability: {
    alwaysReady: cards.filter((c) =>
      c.versions.slice(0, 4).every((v) => v.ready),
    ).length,
    same: cards.filter((c) => c.stable && c.same).length,
    close: cards.filter((c) => c.stable && c.worst >= 99).length,
    published: catalog.length,
    retained: [0, 1, 2, 3].map(
      (k) =>
        cards.filter((c) => c.released && c.versions[k].publishedScore >= 99)
          .length,
    ),
  },
  detail: {
    main: result.detail.main,
    extra: result.detail.extra,
    eligible: result.detail.eligible,
    usd: result.detail.evidence.estimate,
    requests: result.detail.evidence.calls,
  },
  retried: {
    count: retried.length,
    ready: retried.filter((r) => r.ready).length,
  },
};
const readLocal = (file) =>
  readFileSync(new URL(file, import.meta.url), "utf8");
const doc =
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'\">" +
  "<title>丹青工坊 1.1 · 人物取色验收</title><style>" +
  readLocal("report.css") +
  '</style><body><header id="top"></header><main></main><script>const data=' +
  JSON.stringify(evaluation).replaceAll("<", "\\u003c") +
  ";\n" +
  readLocal("report-client.js") +
  "</script></body></html>";
writeFileSync(join(out, "check.html"), doc);

// Only the four-round gains not in the live collection. Use the complete
// third run throughout, never mix the most flattering answers from runs.
const dir = join(series(3), "browser");
const past = read(join(dir, "manifest.json")),
  list = read(join(dir, "ready.json"));
const records = spaceBatch(
  cards
    .filter((t) => t.new && !t.released)
    .map((t) => {
      const i = original.findIndex((q) => q.id === t.id);
      const p = list.find((p) => p.folder === past[i].folder);
      assert(p && p.color === primary(rows[2][i]).color);
      assert(t.versions.slice(0, 4).every((v) => v.ok && v.passed && v.ready));
      const others = findNearest(t.id, p);
      return {
        ...p,
        artworkId: t.id,
        title: t.title,
        closestExisting: others[0],
        avoidAdjacent: others.filter((j) => j.conflict).map((j) => j.id),
        repeatCheck: t.versions.slice(0, 4).map((v) => ({
          round: v.n,
          prompt: v.after.prompt,
          color: v.after.color,
          sample: v.after.sample,
          ready: v.ready,
        })),
        comparison: t.versions
          .filter((v) => v.choice)
          .map((v) => ({ round: v.n, result: v.choice })),
      };
    }),
);
for (const r of records)
  for (const p of records)
    if (p !== r && near(p, r).conflict) r.avoidAdjacent.push(p.artworkId);
const archive = readFileSync(join(dir, "ready.zip"));
assert.equal(fingerprint(archive), result.series[2].readyZip);
const paths = new Set(records.map((r) => r.frame.file));
const files = unzipSync(archive, { filter: (e) => paths.has(e.name) });
assert.equal(paths.size, records.length);
assert.equal(Object.keys(files).length, paths.size);
files["questions.csv"] = questions(records, [], true);
files["palette.json"] = strToU8(JSON.stringify(records, null, 2));
for (const p of records) {
  const t = roster.get(p.artworkId);
  assert(t && t.color === p.color);
  assert.deepEqual(new Set(t.separateFrom), new Set(p.avoidAdjacent));
}
files["rotation.json"] = strToU8(JSON.stringify(trial, null, 2));
files["排题参考.csv"] = spacingCSV(trial);
files["先读我.txt"] = strToU8(`丹青工坊 1.1 · 新增候选 ${records.length} 幅

${records
  .map(
    (
      p,
      i,
    ) => `${i + 1}. 《${p.title}》　${p.frame.prompt}　${p.color}　${p.recipe.length} 笔
   题图 ${p.frame.file}　与《${p.closestExisting.title}》的原色最接近，建议隔开。`,
  )
  .join("\n\n")}

每幅都在三次原图和一次压缩图中通过主衣物与底色预标、题面盲审。题图与原色统一取第三轮原图的工坊导出。候选仍可能有审美分歧。仅供本项目内部出题，未校订画史、授权或游戏文案，未导入线上版本。

先看《持瓶仕女》和《亭畔母子图》。两幅的长裙都在全画换位比较中得到一致偏好。

「排题参考.csv」列出已有 35 题和 4 幅候选能否相邻。rotation.json 中的 separateFrom 是建议隔开的编号，example 仅列一次示例。继续保留每局随机出题。离线混排 ${trial.attempts} 局，有 ${trial.bad} 局出现相邻近色或配方重合过高的情况。

用 frame.file 找干净题图。白圈中心在 frame.localSample 的横纵坐标各加 0.5 处。sample 是整张分析底图的坐标。closestExisting 给出现有 35 题中的最近色，avoidAdjacent 还包括这批候选中不宜紧挨着出现的画目。重复判断沿用项目已用的近色和配方阈值。原色、衣物和配方保持不变。
`);
const bundle = zipSync(files, { level: 0 });
assert.deepEqual(
  JSON.parse(strFromU8(unzipSync(bundle)["palette.json"])),
  records,
);
writeFileSync(join(out, "additions.zip"), bundle);
const extras = await packExtras(result, catalog, records, bundle, large);
write(join(out, "additions.json"), {
  ids: records.map((r) => r.artworkId),
  extras,
  report: fileHash(join(out, "check.html")),
  zip: fingerprint(bundle),
});
console.log(
  "离线报告",
  Buffer.byteLength(doc),
  "字节，新增候选",
  records.map((t) => t.artworkId),
);
