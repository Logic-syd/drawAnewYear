import {
  esc,
  sceneBook,
  sceneCSS,
  followSwatch,
  frameOutline,
  paintingWindow,
} from "./sceneView.ts";
import type { Scene } from "./scene.ts";
import {
  phoneBox,
  type FramedSwatch,
  type ClothingFrame,
} from "./autoFrame.ts";
import { delta, type Candidate } from "./audit.ts";
import { frame, visibilityLimits } from "./visibility.ts";
import { usableDye } from "./palette.ts";
import {
  priority,
  arrange,
  recommended,
  type Curated,
} from "./fabric/select.ts";
import { spaceBatch, neighbors } from "./fabric/order.ts";
declare const STUDIO_VERSION: string;
const version = typeof STUDIO_VERSION === "string" ? STUDIO_VERSION : "1.1";
export type Check = {
  errors: string[];
  warnings: string[];
  mask: string;
  preview: string;
};
type Row = {
  folder: string;
  name: string;
  reason: string;
  parts: Candidate[];
  swatches: Curated[];
  frames?: ClothingFrame[];
  artwork?: string;
  scene?: Scene;
  aiDyes?: boolean;
  selection?: import("./screening/decision.ts").Selection;
  aiModel?: string;
  checks: Check[];
  thumbnail: string;
  size?: [number, number];
};
const cssColor = (color: string) =>
  /^#[0-9a-f]{6}$/i.test(color) ? color : "transparent";

export function dyePlan(items: Row[]) {
  return spaceBatch(
    arrange(
      items
        .filter((i) => i.selection?.keep !== false)
        .flatMap((i) =>
          i.swatches
            .filter((p) => !p.frame?.small)
            .map((p) => ({ ...p, folder: i.folder, source: i.name })),
        ),
    ),
  );
}
type Palette = ReturnType<typeof dyePlan>;

export const paletteCSS =
  sceneCSS +
  `
  .tabs{position:sticky;top:0;display:flex;align-items:center;gap:8px 18px;background:#fcfaf2f7;border-bottom:1px solid #cfc6ac;padding:8px 14px;z-index:5;flex-wrap:wrap;margin:15px 0;font:14px/1.6 system-ui}
  .tabs a{color:#155143;text-decoration:none;padding:2px 0}
  .tabs a:hover{text-decoration:underline;text-underline-offset:3px}
  .tabs a:last-child{margin-left:auto}
  #people,#palette,#rows,#actions,[id^="art-"],.scene-book .costume{scroll-margin-top:68px}
  @media(max-width:440px){.tabs{font-size:12px;padding:8px;gap:4px 10px}}
  .dyes{margin:22px 0;padding:16px 18px;background:#fffefa;border:1px solid #dedecf;border-radius:12px}
  .dyes h3{margin:0;font:600 19px/1.5 var(--serif,serif)}
  .dyes p{margin:4px 0 0;color:#55685d;font-size:13px}
  .dyes ol+h3{margin-top:22px;border-top:1px solid #dedecf;padding-top:16px}
  .dyes ol{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(144px,100%),1fr));gap:12px 6px;list-style:none;padding:0;margin:14px 0 0}
  .dyes li{min-width:0;break-inside:avoid}
  .dyes a{display:block;color:#193e37;text-decoration:none;font-size:13px;line-height:1.55;font-variant-numeric:tabular-nums}
  .dyes a:hover,.dyes a:focus-visible{text-decoration:underline}
  .dyes span{display:flex;align-items:end;height:54px;padding:6px;border-radius:6px;margin-bottom:5px;print-color-adjust:exact}
  .dyes .detail{display:grid;place-items:center;overflow:hidden;height:${frame.height}px;background:#f4efe4;border-radius:6px 6px 0 0}
  .dyes .print{position:relative;overflow:hidden;max-width:100%}
  .dyes .print img{position:absolute;height:auto;max-width:none}
  .dyes .print::after{content:"";position:absolute;left:var(--x);top:var(--y);transform:translate(-50%,-50%);box-sizing:border-box;width:16px;height:16px;border-radius:50%;border:2px solid white;box-shadow:0 0 3px #0009,inset 0 0 3px #0009}
  #hideMarkers:checked ~ ol .print::after{display:none}
  .dyes label{font-size:13px;color:#42594d;cursor:pointer}
  .dyes input{vertical-align:middle;accent-color:#15433b}
  .dyes .detail + span{border-radius:0 0 6px 6px}
  .dyes strong{background:#fffaf0;color:#193e37;border-radius:4px;padding:1px 5px}
  .dyes small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;color:#55685d}
  .dyes .with-frame{container-type:inline-size;grid-template-columns:minmax(0,1fr)}
  .dyes .with-frame .print::after{width:var(--marker);height:var(--marker);border-width:clamp(1.5px,2.18cqw,3px)}
  .dyes .source-sheet{display:none;background-size:100% 100%}
  #fullArt:checked~ol .with-frame .print{display:none}
  #fullArt:checked~ol .source-sheet{display:block}
  #fullArt{margin-left:18px}
  #readyOnly{margin-left:18px}
  #readyOnly:checked~ol li:not([data-status="ready"]),#readyOnly:checked~.also,#readyOnly:checked~.also+p,#readyOnly:checked~.also~ol{display:none}
  .dyes .verdict{margin-top:5px;font:600 13px/1.5 system-ui;color:#19594c}
  .dyes [data-status="held"] .verdict{color:#a44925}
  .dyes .explain{margin-top:2px;white-space:normal;overflow-wrap:anywhere;line-height:1.55}
  .dyes .prompt{font:600 14px/1.5 var(--serif,serif);padding:5px 0}
  .dyes .answer{overflow-wrap:anywhere}
  .dyes .with-frame~.answer span{height:42px}
  .dyes .with-frame+.prompt{min-height:51px;display:flex;align-items:center}
  .dyes .with-frame{border-radius:6px}
  @media(max-width:440px){.dyes .with-frame+.prompt{min-height:49px;font-size:13px}}
  #hideMarkers:checked~ol .with-frame ~ .answer,#hideMarkers:checked~ol .frame-outline{display:none}
  #hideMarkers:checked~ol .with-frame{border-radius:6px}
  .dyes .frame-summary{font-variant-numeric:tabular-nums;color:#183e36;margin:10px 0}
  [id^="art-"]:target{background:#fbf0d9;scroll-margin:12px}
  @media(max-width:420px){.dyes{padding:12px}.dyes ol{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
function detail(row: Row | undefined, p: FramedSwatch) {
  if (!row?.size || !row.thumbnail) return "";
  const [w, h] = row.size;
  if (p.frame && row.artwork) {
    const width = Math.min(phoneBox.width, (phoneBox.height * w) / h);
    return `<div class="detail with-frame">${paintingWindow(row.size, row.folder, p.frame, true)}<div class="source-sheet sheet-${esc(row.folder)}" role="img" aria-label="全画中的取景范围" style="width:${width}px;aspect-ratio:${w}/${h}">${frameOutline(row.size, p.frame)}</div></div>`;
  }
  const [sx, sy, sw, sh] = p.focus ?? [0, 0, w, h];
  const [x, y] = p.sample;
  const width = Math.min(frame.width, (frame.height * sw) / sh);
  return `<div class="detail"><div class="print" style="width:${width}px;aspect-ratio:${sw}/${sh};--x:${(100 * (x + 0.5 - sx)) / sw}%;--y:${(100 * (y + 0.5 - sy)) / sh}%"><img alt="取色位置" src="${esc(row.thumbnail)}" style="width:${(100 * w) / sw}%;left:${(-100 * sx) / sw}%;top:${(-100 * sy) / sh}%"></div></div>`;
}

export function dyeAlternates(items: Row[], palette: Palette) {
  const result: Palette = [];
  for (const row of items) {
    const first = palette.find((p) => p.folder === row.folder);
    if (row.selection?.keep === false || (!first?.garment && !row.frames))
      continue;
    for (const p of row.swatches
      .filter(usableDye)
      .sort((a, b) => priority(b) - priority(a))) {
      if (p.garment && p.garment.index !== first?.garment?.index)
        result.push({ ...p, folder: row.folder, source: row.name });
    }
  }
  return result;
}

export function paletteBanner(palette: Palette, items: Row[]) {
  const ai = items.some((i) => i.aiDyes) || palette.some((p) => p.garment);
  const models = [...new Set(items.map((i) => i.aiModel).filter(Boolean))].join(
    "、",
  );
  const modelLine = models ? `<p>识别模型　${esc(models)}</p>` : "";
  const alternates = dyeAlternates(items, palette);
  const pictures = [...palette, ...alternates].filter((p) => p.frame);
  const closeups = pictures.filter((p) => p.frame?.mode === "detail").length;
  const small = pictures.filter((p) => p.frame?.small).length;
  const checked = palette.some((p) => p.fabric);
  const count = palette.filter(recommended).length;
  const adjacent = checked ? neighbors(palette.filter(recommended)).length : 0;
  if (!palette.length && !alternates.length)
    return (
      '<div class="dyes"><h3>染色题</h3>' +
      modelLine +
      "<p>" +
      (ai
        ? items.some((i) => i.selection) &&
          !items.some((i) => i.selection?.keep)
          ? "这批画没有合适的大片衣色，已跳过。可继续添加新画。"
          : "未找到符合取色和笔数要求的衣物。请查看逐画识别结果。"
        : "本批暂未找到既醒目又有合适配方的大色块。小色块若有可用配方，可在逐画分析文件里查看。") +
      "</p></div>"
    );
  function card(p: Palette[number], tag: string) {
    const g = p.garment;
    const web = (p as { web?: import("./screening/colour.ts").Proof }).web;
    const state = tag === "备选" ? "other" : recommended(p) ? "ready" : "held";
    const status =
      p.fabric && state !== "other"
        ? '<div class="verdict">' +
          (state === "ready" ? "推荐" : "暂缓") +
          "</div>" +
          '<small class="explain">' +
          esc(
            state === "held"
              ? p.fabric.reasons.join("，")
              : web?.status === "review"
                ? "白圈内的颜色有深浅，建议复核"
                : (p.fabric.basis ??
                  (p.fabric.original
                    ? "取色点已移到同件衣物上更清楚的位置"
                    : "衣料和取色点清楚")),
          ) +
          "</small>"
        : "";
    const label =
      p.subject?.title ||
      (g ? (g.tone ? g.tone + "色" : "") + g.label : "图 " + p.folder);
    return `<li${checked ? ' data-status="' + state + '"' : ""}><a href="#${g?.wearer ? "who" : "art"}-${esc(p.folder)}" title="${esc(p.source)}"${g?.wearer ? ` data-layer="${g.index + 1}"` : ""}>
          ${detail(
            items.find((i) => i.folder === p.folder),
            p,
          )}
          ${p.frame ? `<div class="prompt">${esc(p.frame.prompt)}</div>` : ""}
          <div class="answer">
          <span style="background:${cssColor(p.color)}"><strong>${tag}</strong></span>
          ${esc(label)} · ${esc(p.color)}
          ${p.frame?.small ? '<small class="frame-warn">衣物偏小 · 仅作备选</small>' : ""}
          ${g?.wearer && !p.frame ? "<small>" + esc(g.wearer.cue) + " · " + esc(g.layer ?? "") + "</small>" : p.subject ? "<small>" + esc(p.subject.location) + "</small>" : ""}
          <small>${esc(p.source)}</small>
          <small>${g ? (p.frame ? (p.frame.mode === "detail" ? "局部取景" : "保留全画") + " · " + esc(g.layer ?? "衣物") : "AI 衣物定位") : "连片近色约 " + p.visibility!.areaPercent + "%"} · ${p.recipe.length} 笔</small>
          <small>契合 ${p.score}% · (${esc(p.sample.join(", "))})</small>
          ${status}
          </div>
        </a></li>`;
  }
  return `<div class="dyes"><h3>染色题 · ${ai ? "AI 衣物初选" : "大色块初选"}　${palette.length} / ${items.length} 幅</h3>${modelLine}
    <p>${ai ? "按衣物选题，亮面、暗褶和绣纹一起看。点击题卡查看穿着者和衣物轮廓，白圈为真实取色点。下方的留白蒙版另行分析。" : "每幅只选一处，相近颜色连成一片，至少占题面画幅的 " + visibilityLimits.minArea + "%。请看原画确认物件，背景也可能入选。"} 每题都验证过 7 到 20 笔内能调到 99%。</p>
    ${pictures.length ? `<p class="frame-summary">局部取景 ${closeups} 件　·　保留全画 ${pictures.length - closeups} 件${small ? "　·　" + small + " 件偏小，仅作备选" : ""}</p>` : ""}
    ${checked && count > 1 ? '<p class="frame-summary">' + (adjacent ? "推荐题中仍有 " + adjacent + " 对相邻题的颜色或配方相近，已保留原题。" : "推荐题已错开相近的原色与配方。") + "</p>" : ""}
    <input id="hideMarkers" type="checkbox"><label for="hideMarkers">${pictures.length ? " 隐藏白圈和答案" : " 隐藏白圈，看看能不能一眼找到这块颜色"}</label>
    ${pictures.length ? '<input id="fullArt" type="checkbox"><label for="fullArt"> 对照全画</label>' : ""}
    ${checked ? '<input id="readyOnly" type="checkbox"' + (count ? "" : " disabled") + '><label for="readyOnly"> 只看推荐 · ' + count + " 题</label>" : ""}
    <ol>${palette.map((p, j) => card(p, "第 " + (j + 1) + " 题")).join("")}</ol>
    ${
      alternates.length
        ? `<h3 class="also">同画备选　${alternates.length} 件</h3><p>备选保留独立的取景和配方。小屏上看不清的衣物会标注为偏小。</p>
    <ol>${alternates.map((p) => card(p, "备选")).join("")}</ol>`
        : ""
    }</div>`;
}

export function report(items: Row[], palette = dyePlan(items)) {
  const all = items.flatMap((i) => i.checks);
  const failed = all.filter((c) => c.errors.length).length,
    missing = items.filter(
      (i) => i.selection?.keep !== false && !i.parts.length,
    ).length;
  const leads = items.flatMap((i) => i.parts.slice(0, 1));
  const similar = leads.filter((p, j) =>
    leads.slice(0, j).some((q) => delta(p.color, q.color) < 0.06),
  ).length;
  const count = items.flatMap((i) => i.parts).filter((p) => p.passed).length;
  const ai = items.some((i) => i.scene);
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>丹青工坊 ${version} · 批量自测</title>
 <style>${paletteCSS}
 *{box-sizing:border-box} body{max-width:1080px;margin:auto;padding:20px;background:#f7f5ec;color:#193e37;font:15px/1.65 system-ui}h1,h3{font-family:serif}header{background:#15433b;padding:15px 25px;color:#fff4d5;border-radius:12px}section{margin:18px 0;padding:14px;background:white;border-radius:12px;break-inside:avoid}h3{margin:0 0 12px;overflow-wrap:anywhere}article{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}img{width:100%;height:230px;object-fit:contain;background:#f5f2ea}i{display:inline-block;width:20px;height:20px;border-radius:50%;vertical-align:middle}small{color:#7b5541}b{color:#a03922} @media(max-width:440px){body{padding:10px}header{padding:13px 15px}header h1{font-size:clamp(18px,6.1vw,22px)!important}}
 @media(max-width:680px){article{grid-template-columns:repeat(2,1fr)} img{height:180px}}</style>
 <header id="top"><h1 style="font-size:clamp(22px,6vw,30px);margin:0 0 5px">丹青工坊 ${version} · 批量自测</h1>${items.length} 幅原画　·　${items.some((i) => i.selection) ? `初筛入选 ${items.filter((i) => i.selection?.keep).length} 幅　·　跳过 ${items.filter((i) => i.selection?.keep === false).length} 幅　·　` : ""}${palette.length} 道染色题</header>
 ${ai ? `<nav class="tabs"><a href="#people">人物与衣物</a><a href="#palette">染色题 · ${palette.length}</a><a href="#rows">蒙版</a><a href="#top">顶部</a></nav>` : ""}
 <div id="people">${sceneBook(items, palette)}</div>
 <div id="palette">${paletteBanner(palette, items)}</div>
 <h3 id="rows">蒙版题 · 逐画校验</h3>
 <p>${all.length} 个区域　·　${count} 个达到 99%　·　${failed} 个区域校验异常　·　${missing} 幅无蒙版<br>跨画近似首选色　${similar} / ${leads.length} 幅</p>
 <p>逐区域回读 PNG，核对底图像素、蒙版、面积、重叠、同画色差和游戏配方。与此前任一首选色的 OKLab 距离低于 0.06 计为跨画近似。白色为选中区域，首列为原图缩略图。校验通过不代表选中了服饰。</p>
 ${items
   .map(
     (i) =>
       `<section id="art-${esc(i.folder)}"><h3>${esc(i.folder)}　${esc(i.name)}　<b>${esc(i.reason)}</b></h3><article>${i.thumbnail ? '<div><img src="' + esc(i.thumbnail) + '">原画</div>' : ""}${i.parts
         .map((p, j) => {
           const c = i.checks[j];
           return `<div><img src="${esc(c.preview)}"><i style="background:${cssColor(p.color)}"></i> ${j ? "备选" : "首选"} · ${esc(p.name)} · ${esc(p.color)}<br>契合 ${p.score}%　面积 ${p.areaPercent}%<br><small>${esc(p.recipe.join(" · "))}</small><br><b>${esc([...c.errors, ...c.warnings].join(" · "))}</b></div>`;
         })
         .join("")}</article></section>`,
   )
   .join(
     "",
   )}${ai ? `<script>document.addEventListener("click",${followSwatch.toString()})</script>` : ""}</html>`;
}
