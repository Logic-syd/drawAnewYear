// An optional per-project working set. Its inclusion test is stricter than
// the gate and never substitutes observations or changes the live product.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { planDyes, recipeOverlap } from "../palette.ts";
import { lab } from "../../src/core.ts";
import { esc } from "../sceneView.ts";
import { read, fingerprint } from "../portrait/cache.mjs";
import { sources } from "../understanding/inputs.mjs";
import { settings } from "./evidence.mjs";
import { out, series, fileHash, write } from "./capture.mjs";

const result = read(join(out, "acceptance.json"));
assert(result.passed);
const runs = [1, 2, 3].map((n) => read(join(series(n), "results.json")));
const stress = read(join(out, "variants", "results.json"));
const rounds = [...runs.map((r) => r.rows), stress.compressed];
const refs = sources("all", true);
const src = join(series(3), "browser");
const pack = join(src, "analysis.zip");
assert.equal(result.delivery.rounds[2].zip, fileHash(pack));
assert.equal(stress.hash, fileHash(join(out, "variants", "candidates.json")));
assert.deepEqual(
  runs.map((r) => r.hash),
  result.report.series,
);
const available = new Map();
const manifest = read(join(src, "manifest.json"));
for (const [i, t] of refs.entries()) {
  const tests = rounds.map((r) => r[i]);
  const votes = [
    ...result.blind.map((x) => x.after.list[i]),
    result.challenge.blind.list[i],
  ];
  assert([...tests, ...votes].every((r) => r.id === t.id));
  if (!votes.every((v) => v.pass) || !tests.every((x) => x.representative))
    continue;
  const samples = tests.map((x) => x.items.find((p) => p.primary));
  const values = samples.map((p) => lab(p.color));
  const farthest = Math.max(
    ...values.flatMap((a) =>
      values.map((b) => Math.hypot(...a.map((v, k) => v - b[k]))),
    ),
  );
  const onePiece = new Set(tests.map((x) => x.selected.reference)).size === 1;
  const valuesByRound = tests.map((r, j) => ({
    target: r.ref.targets[r.selected.reference].piece,
    color: samples[j].color,
  }));
  const meta = manifest[i];
  assert.equal(meta.source, t.file);
  available.set(meta.folder, {
    id: t.id,
    title: t.title,
    folder: meta.folder,
    size: t.size,
    image: t.image,
    source: t.file,
    onePiece,
    farthest,
    close: onePiece && farthest <= settings.evidence.radius,
    valuesByRound,
    chosen: samples[2],
  });
}
const palette = read(join(src, "palette.json"));
const csv = readFileSync(join(src, "questions.csv"), "utf8").split("\r\n");
const retained = palette.flatMap((p, index) => {
  const candidate = available.get(p.folder);
  if (!candidate) return [];
  const { chosen, ...x } = candidate;
  for (const key of ["color", "sample", "score", "recipe", "garment"])
    assert.deepEqual(p[key], chosen[key]);
  assert.equal(p.frame.prompt, chosen.frame.prompt);
  assert.deepEqual(p.frame.localSample, chosen.frame.localSample);
  assert(csv[index + 1].startsWith('"' + p.folder + '",'));
  return [{ ...x, record: p, csv: csv[index + 1] }];
});
// Removing ineligible cards can leave visually similar neighbours. Apply
// the production order again, without ever changing a painting's selection.
const byFolder = new Map(retained.map((r) => [r.folder, r]));
const rows = planDyes(retained.map((r) => r.record)).map((p) =>
  byFolder.get(p.folder),
);
assert.equal(rows.length, available.size);
function neighbors(list) {
  const edges = list.slice(1).map(({ record: b }, i) => {
    const a = list[i].record;
    return {
      delta: Math.hypot(...lab(a.color).map((v, j) => v - lab(b.color)[j])),
      overlap: recipeOverlap(a.recipe, b.recipe),
    };
  });
  return {
    minimum: Math.min(...edges.map((e) => e.delta)),
    maximumOverlap: Math.max(...edges.map((e) => e.overlap)),
  };
}
const sequence = { before: neighbors(retained), after: neighbors(rows) };
assert(rows.length > 0);
const names = new Set(rows.map((r) => r.record.frame.file));
assert.equal(names.size, rows.length);
for (const name of names)
  assert(/^\d{4}\/(image|frames\/\d+)\.png$/.test(name));
const files = unzipSync(readFileSync(pack), {
  filter: (file) => names.has(file.name),
});
assert.equal(Object.keys(files).length, rows.length);
const common = rows.filter((r) => r.close).length;
const changed = rows.filter((r) => !r.onePiece);
const cards = rows
  .map(({ title, id, image, record: p, size, onePiece, valuesByRound }, i) => {
    const [x, y, w, h] = p.frame.focus,
      [sx, sy] = p.frame.localSample,
      [W, H] = size;
    const name = esc(title);
    assert(/^#[0-9A-Fa-f]{6}$/.test(p.color));
    const note = onePiece
      ? ""
      : `<p>压缩图选中${esc(valuesByRound[3].target)}，两件都在指定范围内。</p>`;
    return `<article data-code="${id}"><div class="num">${String(i + 1).padStart(2, "0")} <span>${id}</span></div>
    <div class="picture" style="--all:${W}/${H};--fullWidth:${(100 * W) / H}cqh">
      <div class="frame" style="aspect-ratio:${w}/${h};width:min(100cqw,${(100 * w) / h}cqh)">
        <img src="${image}" style="width:${(100 * W) / w}%;height:${(100 * H) / h}%;left:${(-100 * x) / w}%;top:${(-100 * y) / h}%" alt="${name}">
        <i style="left:${(100 * (sx + 0.5)) / w}%;top:${(100 * (sy + 0.5)) / h}%;--fullX:${(100 * (p.sample[0] + 0.5)) / W}%;--fullY:${(100 * (p.sample[1] + 0.5)) / H}%"></i>
      </div>
    </div>
    <div class="swatch" style="background:${p.color}"></div>
    <h2>${name}</h2>
    <p>${esc(p.frame.prompt)}</p>
    <div class="answer">
      <div class="meta"><span>${p.color}</span><span>${p.recipe.length} 笔</span><span>${p.score.toFixed(1)}%</span></div>
      <details><summary>看参考配方</summary><p>${esc(p.recipe.join(" · "))}</p>${note}</details>
    </div>
  </article>`;
  })
  .join("");
const about = `三轮原图和一轮压缩图中，每次都选对主要衣物、取到成片底色并通过 AI 看图复核。${common} 幅始终是同一件衣物，最大色差在 ${settings.evidence.radius} 内。${changed.map((r) => "《" + esc(r.title) + "》有两个合格部位，压缩后选中了" + esc(r.valuesByRound[3].target) + "。").join("")}这里保留第三轮原图的实际题目。`;
const style = readFileSync(new URL("./shortlist.css", import.meta.url), "utf8");
const doc = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'">
<title>妈妈的新衣 · ${rows.length} 道内部样题</title><style>${style}</style></head>
<body><header><div class="wrap"><div class="mast">画个中国年　·　丹青工坊 1.0</div><h1>妈妈的新衣 <b>${rows.length} 题</b></h1><p>每幅一题，三轮原图和一轮压缩图都过关。${common} 幅始终选中同一件衣物。${changed.map((r) => "《" + esc(r.title) + "》有两件合格，这里取" + esc(r.valuesByRound[2].target) + "。").join("")}</p></div></header>
<main class="wrap">
<input class="toggle" type="checkbox" id="hide"><input class="toggle" type="checkbox" id="full">
<div class="tools"><label for="hide">隐藏白圈和答案</label><label for="full">对照全画</label></div>
<section>${cards}</section><footer>本版样题供内部制题使用　·　未加入线上题库</footer>
</main></body></html>`;
const data = rows.map(
  ({ record, id, title, valuesByRound, onePiece, farthest, close }) => ({
    ...record,
    artworkId: id,
    title,
    repeatCheck: { valuesByRound, onePiece, farthest, close },
  }),
);
const json = JSON.stringify(data, null, 2) + "\n";
const readme = `丹青工坊 1.0　·　妈妈的新衣　·　${rows.length} 幅内部样题

直接用浏览器打开 report.html，可以隐藏答案、对照全画、展开参考配方。无需联网和密钥。
${about}
筛出样题后按工坊的颜色和配方差异规则重新排列。题图来自实际导出的无标记 PNG。每行对应一道题，目录号保留原批次编号，因此不连续。questions.csv 与 palette.json 按同一顺序排列。文件位置为 frame.file，白圈取 frame.localSample 对应的像素中心，横纵从 0 开始。每题含能达到 99% 的一份真实配方。repeatCheck 保存四轮部位和目标色的观察结果。

这批是按更严格交集筛出的候选，同一幅只保留一道，测试集总成绩仍以全部 45 幅计算。供项目内部制题使用，未校订画史和授权，未自动导入或发布游戏。
`;
const guide = [csv[0], ...rows.map((r) => r.csv)].join("\r\n");
Object.assign(files, {
  "先读我.txt": strToU8(readme),
  "questions.csv": strToU8(guide),
  "palette.json": strToU8(json),
  "report.html": strToU8(doc),
});
const compressed = zipSync(files, { level: 0 });
const check = unzipSync(compressed);
for (const k of Object.keys(files))
  assert.equal(fingerprint(check[k]), fingerprint(files[k]));
assert.deepEqual(JSON.parse(strFromU8(check["palette.json"])), data);
writeFileSync(join(out, "shortlist.html"), doc);
writeFileSync(join(out, "shortlist.zip"), compressed);
write(join(out, "shortlist.json"), {
  total: rows.length,
  common,
  sequence,
  changed: changed.map((t) => t.id),
  ids: rows.map((r) => r.id),
  source: result.delivery.rounds[2].zip,
  report: fingerprint(doc),
  bundle: fingerprint(compressed),
});
console.log(
  "原图与压缩图均通过",
  rows.length,
  "同件近色",
  common,
  "双主目标",
  changed.map((t) => t.title),
);
