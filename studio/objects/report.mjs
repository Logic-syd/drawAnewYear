import { score } from "./shortlist.mjs";

const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const pct = (n) => (100 * n).toFixed(2) + "%";
// Do not round a value just under a threshold up to the passing value.
const fraction = (n, limit) =>
  n < limit && pct(n) === pct(limit) ? "&lt;" + pct(limit) : pct(n);
const badge = { full: "整幅清楚", local: "局部清楚", hold: "暂缓" };
const approved = (r) => r.detail?.results.some((item) => item.point);
const tag = (text, good) =>
  `<span class="tag ${good ? "good" : ""}">${escape(text)}</span>`;

function figure(row, hit) {
  const { detail } = row;
  const src = detail?.photo ?? row.thumb;
  const point = hit?.point;
  const marker = point
    ? `<i style="left:${pct((point.x + 0.5) / detail.width)};top:${pct((point.y + 0.5) / detail.height)}"></i>`
    : "";
  const alt = escape(row.title);
  if (!hit?.overlay)
    return `<div class="photo"><img alt="${alt}" src="${src}"></div>`;
  const view = hit.metrics.view;
  const [w, h] = detail.analysisSize;
  return `<label class="photo"><input type="checkbox" aria-label="查看实色范围">
    <span class="painting">
      <img alt="${alt}" src="${src}">
      <img class="shade" alt="" src="${hit.overlay}">
      <span class="crop" style="left:${pct(view.x / w)};top:${pct(view.y / h)};width:${pct(view.width / w)};height:${pct(view.height / h)}"></span>
      ${marker}
    </span>
    <span class="switch"></span>
  </label>`;
}
function surface(row, hit) {
  const { point, item, metrics, decision } = hit;
  return `<section class="surface">
    ${figure(row, hit)}
    <div class="reading">
      ${tag(badge[decision], !!point)}
      <h3>${escape(item.name)}</h3>
      <p>${escape(item.face)}</p>
      ${point ? `<div class="swatch"><span style="background:${point.hex}"></span><strong>原画取色</strong><code>${point.hex}</code></div>` : ""}
      <div class="pair"><div>全画占比<b>${fraction(metrics.full, 0.01)}</b></div><div>局部占比<b>${fraction(metrics.local, 0.03)}</b></div></div>
      <p class="why">${escape(hit.reason)}</p>
    </div>
  </section>`;
}
function card(row) {
  const { detail, error } = row;
  const first = detail?.results[0];
  return `<article id="p${row.place}">
    <h2><em>${String(row.place).padStart(2, "0")}</em>${escape(row.title)}</h2>
    ${
      first
        ? surface(row, first)
        : `<section class="surface">${figure(row)}<div class="reading">
      ${tag(error ? "处理失败" : detail ? "未找到可量实面" : "待分析", !detail && !error)}
      <h3>${escape(detail ? "暂无合适部位" : row.structure.name)}</h3>
      <p>${escape(error || detail?.note || row.structure.reason)}</p></div></section>`
    }
    ${first ? `<p class="note">${detail.differentKind ? `<b>初筛关注${escape(row.structure.kind)}，细看后测量${escape(first.item.kind)}。</b> ` : ""}${escape(detail.note.replaceAll("；", "。"))}</p>` : ""}
    ${
      detail?.results.length > 1
        ? `<details><summary>同画其他家具 · ${detail.results.length - 1} 件</summary>${detail.results
            .slice(1)
            .map((r) => surface(row, r))
            .join("")}</details>`
        : ""
    }
  </article>`;
}
function other(row) {
  const status = row.duplicate
    ? "重复"
    : row.error
      ? "处理失败"
      : score(row)
        ? "备选"
        : "略过";
  return `<li><b>${escape(row.title)}</b>${tag(status, status === "备选")}<span>${escape(row.error || row.structure?.reason || row.screen?.reason || "同一文件只分析一次")}</span></li>`;
}
export function report({ rows, selected }) {
  const screened = rows.filter((r) => r.screen).length;
  const evaluated = selected.filter((r) => r.detail);
  const hits = evaluated.filter(approved);
  const errors = rows.filter((r) => r.error).length;
  const extras = rows.filter((r) => !r.place);
  return `<section class="summary">
    <p>初筛 ${screened} 幅　·　复核 ${rows.filter((r) => r.structure).length} 幅　·　选中 ${selected.length} 幅</p>
    <h2>${evaluated.length ? `已分析 ${evaluated.length} 幅，其中 ${hits.length} 幅有大块底色` : selected.length ? "先看入选的家具" : "这批没有入选的画"}</h2>
    ${errors ? `<p class="error">${errors} 幅处理失败，未作去留判断。可重新筛画，已有识别会从缓存读取。</p>` : ""}
    ${hits.length ? `<nav aria-label="按原色跳转">${hits.map((r) => `<a href="#p${r.place}" title="${escape(r.title)}"><span style="background:${r.detail.results[0].point.hex}"></span>${String(r.place).padStart(2, "0")} · ${escape(r.detail.results[0].item.face)}</a>`).join("")}</nav>` : ""}
    ${
      evaluated.length
        ? `<p>白圈标出原图取色点。点图可看实测范围，亮处是计入的底色，虚线框是建议局部。</p>
    <details><summary>多大算够大</summary>
      <p>同一件家具的同一实面，扣除遮挡和异色后，主色至少占整幅画的 1%，在保留完整家具的局部至少占 3%。局部每个方向最多放大 2.2 倍。缩入 160 × 240 的画框后，还要有一块宽度至少 8 像素的实色，排除细腿和碎花纹。</p>
      <p>占比按图像实测估算，画面与部位由 AI 识别，色块取自原图。只分析家具，不生成题目。</p></details>`
        : ""
    }
  </section>
  <div class="cards">${selected.map(card).join("")}</div>
  ${extras.length ? `<details class="other" ${!selected.length || errors ? "open" : ""}><summary>查看其余 ${extras.length} 幅的筛选记录</summary><ul>${extras.map(other).join("")}</ul></details>` : ""}`;
}
export function standalone(batch, css) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'"><title>给家里添点年味 · 家具图册</title>
  <style>${css}</style><body><header><div class="brand"><b>丹青</b> 丹青工坊 <span>家具图册</span></div><h1>给家里添点年味</h1></header>
  <main>${report(batch)}</main></body></html>`;
}
