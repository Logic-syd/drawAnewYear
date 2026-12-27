import {
  phoneBox,
  type ClothingFrame,
  type FramedSwatch,
} from "./autoFrame.ts";

import type { Scene } from "./scene.ts";
import { usableDye, type Swatch } from "./palette.ts";

export const esc = (v: string) =>
  v
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const safeColor = (c: string) =>
  /^#[0-9a-f]{6}$/i.test(c) ? c : "transparent";
type Illustrated = {
  folder: string;
  name: string;
  selection?: import("./screening/decision.ts").Selection;
  reason?: string;
  thumbnail: string;
  size?: [number, number];
  scene?: Scene;
  swatches: FramedSwatch[];
  frames?: ClothingFrame[];
  artwork?: string;
};
const marks = [
  "#a83826",
  "#0d665e",
  "#5c4076",
  "#855209",
  "#154c83",
  "#803556",
  "#315637",
];
// One encoded image per painting, shared by every layer in the live view
// and in the standalone file. No blob URL or dependency on a local server.
function artworkRule(item: Illustrated) {
  const { folder, artwork } = item;
  if (
    !artwork ||
    !/^\d+$/.test(folder) ||
    !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(artwork)
  )
    return "";
  return `<style>.sheet-${folder}{background-image:url("${artwork}")}</style>`;
}
export function frameOutline(size: [number, number], frame: ClothingFrame) {
  const [x, y, w, h] = frame.focus,
    [W, H] = size;
  return `<div class="frame-outline" style="left:${(100 * x) / W}%;top:${(100 * y) / H}%;width:${(100 * w) / W}%;height:${(100 * h) / H}%"></div>`;
}

export function paintingWindow(
  size: [number, number],
  folder: string,
  frame: ClothingFrame,
  card = false,
) {
  const [x, y, w, h] = frame.focus,
    [W, H] = size;
  const [u, v] = frame.localSample ?? [0, 0];
  const width = Math.min(phoneBox.width, (phoneBox.height * w) / h);
  const position = (start: number, total: number, span: number) =>
    total === span ? 0 : (100 * start) / (total - span);
  const crop = `width:${width}px;aspect-ratio:${w}/${h};background-size:${(100 * W) / w}% ${(100 * H) / h}%;background-position:${position(x, W, w)}% ${position(y, H, h)}%`;
  const ring = card
    ? `;--x:${(100 * (u + 0.5)) / w}%;--y:${(100 * (v + 0.5)) / h}%;--marker:min(19px,${1900 / width}cqw)`
    : "";
  return `<div class="window sheet-${esc(folder)}${card ? " print" : ""}" data-focus="${frame.focus.join(",")}" role="img" aria-label="${esc(frame.prompt)}" style="${crop}${ring}"></div>`;
}

function proof(item: Illustrated, frame: ClothingFrame) {
  if (!frame.prompt)
    return '<div class="proof"><strong>仅作识别</strong><small>此件已跳过，没有制作题图</small></div>';
  const description = frame.mode === "full" ? "保留全画" : "局部取景";
  const tip = frame.warning || (frame.small ? "衣物偏小" : "");
  return `<div class="proof"><strong>${description}</strong><div class="proof-image">${paintingWindow(item.size!, item.folder, frame)}</div><div class="question">${esc(frame.prompt)}</div><small>衣物约占 ${frame.areaPercent}%</small>${tip ? `<small class="frame-warn">${esc(tip)}</small>` : ""}</div>`;
}

export const sceneCSS = `
.scene-book{background:#fffcf5;color:#1b3f38;border-radius:12px;border:1px solid #dedacc;padding:18px;margin:18px 0}
.scene-book h3{margin:0 0 4px;font:600 19px/1.5 var(--serif,serif)}
.scene-book>p,.scene-book summary small{color:#596653;font-size:13px;margin:0 0 12px}
.scene-book details{border-top:1px solid #dedacc;padding:10px 0;break-inside:avoid}
.scene-book summary{cursor:pointer;overflow-wrap:anywhere;line-height:1.75}
.scene-book summary small{margin-left:10px;display:inline-block}
.scene-book .concern{color:#923d25;margin-left:10px;font-size:13px}
.costume{display:grid;grid-template-columns:min(42%,330px) minmax(0,1fr);gap:5px 16px;position:relative;align-items:center;font:14px/1.52 system-ui;padding:10px 0;scroll-margin:20px}
.costume .paper{grid-column:1;grid-row:1/span var(--rows);width:100%;height:100%;min-height:var(--height);background:#f3ecdc;border-radius:6px}
.costume .ink{grid-column:1;grid-row:1/span var(--rows);justify-self:center;position:relative;width:min(100%,var(--width));aspect-ratio:var(--ratio);pointer-events:none}
.costume .ink img,.costume .ink svg{width:100%;height:100%;display:block;position:absolute;inset:0;background:transparent}
.costume .pin,.costume .ring{position:absolute;transform:translate(-50%,-50%);border-radius:100%;display:grid;place-items:center;box-shadow:0 1px 5px #1a100c80,inset 0 0 0 1px #fffb; color:#fff;font:700 12px system-ui;height:20px;width:20px}
.costume .ring{width:12px;height:12px;border:2px solid white;box-shadow:0 0 0 1px #1f332e88}
.costume label{display:flex;align-items:center;gap:9px;min-width:0;padding:8px 10px;border:1px solid #dedacc;border-radius:7px;cursor:pointer;background:#fffefa;grid-column:2;overflow-wrap:anywhere}
.costume label em{flex-shrink:0;border-radius:50%;width:21px;height:21px;line-height:21px;text-align:center;color:#fff;font-style:normal;font-size:12px}
.costume label small{display:block;color:#526354;font-size:12px;line-height:1.5}
.costume label b{display:inline-block;border-radius:4px;width:18px;height:18px;border:1px solid #0001;flex-shrink:0;margin-left:auto}
.costume input{position:absolute;width:1px;height:1px;opacity:0}
.costume input+label+.ink{display:none}
.costume input:checked+label+.ink{display:block}
.costume label:hover{border-color:#8ba19a}
.costume input:checked+label{border-color:#448277;background:#e6f2ec;box-shadow:inset 3px 0 #347465}
.costume input:focus-visible+label{outline:2px solid #b6632a}
@media(max-width:570px){
.scene-book{padding:12px}
.scene-book summary small{display:block;margin:4px 0 0}
.costume{grid-template-columns:100%;gap:5px}
.costume .paper,.costume .ink{grid-row:1}
.costume .paper{min-height:0}
.costume label{grid-column:1}
.costume .ink{width:min(100%,var(--mobile))}
}
.window,.source-sheet{background-repeat:no-repeat;position:relative;max-width:100%;overflow:hidden}
.frame-outline{position:absolute;box-sizing:border-box;box-shadow:0 0 0 600px #0f241e50,inset 0 0 0 1px #fff2ca,inset 0 0 0 2px #47321480}
.framed .cut{position:absolute;inset:0;overflow:hidden}
.costume.framed{grid-template-columns:min(33%,310px) 181px minmax(0,1fr);gap:6px 15px}
.framed label{grid-column:3}
.framed .proof{grid-column:2;grid-row:1/span var(--rows);display:none;align-self:stretch;background:#eef2e8;border:1px solid #d5e0d2;border-radius:6px;align-items:center;justify-content:center;flex-direction:column;gap:7px;padding:12px 8px;text-align:center;min-width:0}
.framed input:checked+label+.ink+.proof{display:flex}
.framed .proof strong{font:600 14px/1.5 var(--serif,serif);color:#345c4f;letter-spacing:1px}
.framed .proof-image{width:100%;display:grid;place-items:center;grid-template-columns:minmax(0,1fr)}
.framed .proof small{display:block;color:#526354;font-variant-numeric:tabular-nums;font-size:12px}
.framed .proof .frame-warn,.dyes .frame-warn{color:#953f25}
.framed .question{font:600 14px/1.45 var(--serif,serif)}
@media(min-width:771px){
  .costume.framed{grid-template-rows:1fr repeat(var(--rows),max-content) 1fr}
  .framed .ink,.framed .paper,.framed .proof{grid-row:1/-1}
  .framed label{grid-row:var(--row)}
}
@media(max-width:770px){
  .costume.framed{grid-template-columns:minmax(0,1fr) min(51%,189px);gap:7px}
  .framed .paper,.framed .ink,.framed .proof{grid-row:1}
  .framed .paper{min-height:0}
  .framed .ink{width:min(100%,var(--mobile))}
  .framed label{grid-column:1/-1}
  .framed .proof{padding:9px 5px}
  .framed .question{font-size:13px}
}
`;

// Radio controls keep the exported report self-contained. No script, reload,
// editing step or external request is needed to inspect each visible layer.
export function sceneView(item: Illustrated, primary?: number) {
  const { scene, folder, thumbnail, size } = item;
  if (!scene || !size || !thumbnail) return "";
  const { regions, people } = scene;
  const [w, h] = size,
    ratio = w / h;
  const prefix = "view-" + esc(folder);
  const color = (id: number) => marks[(id - 1) % marks.length];
  const pin = (p: Scene["people"][number]) =>
    `<span class="pin" style="left:${p.face[0] / 10}%;top:${p.face[1] / 10}%;background:${color(p.id)}">${p.id}</span>`;
  const rules = item.frames?.length ? artworkRule(item) : "";
  const frames = rules ? item.frames : undefined;
  const framed = !!frames?.length;
  const mode = (k: number, title: string, layer: string, preview = "") =>
    `<input id="${prefix}-${k}" type="radio" name="${prefix}"${k === (primary ?? -1) + 1 ? " checked" : ""}><label for="${prefix}-${k}"${framed ? ` style="--row:${k + 2}"` : ""}>${title}</label><div class="ink" aria-hidden="true">${layer}</div>${preview}`;
  const buttons = regions.map((g, index) => {
    const p = g.wearer!;
    const pick = item.swatches.find((s) => s.garment?.index === index);
    const usable = pick && usableDye(pick);
    const tag =
      g.excluded || pick?.frame?.warning
        ? "仅识别"
        : primary === index
          ? "首选"
          : usable
            ? "备选"
            : "未选入";
    const mark = color(p.id);
    const frame = frames?.[index];
    const reason = g.excluded || frame?.warning;
    const hint =
      reason ||
      (usable
        ? pick.recipe.length + " 笔" + (frame?.small ? " · 衣物偏小" : "")
        : "");
    const points = g.polygons
      .map(
        (poly) =>
          `<polygon points="${poly.map((v) => v.join(",")).join(" ")}" vector-effect="non-scaling-stroke" />`,
      )
      .join("");
    const ring = usable
      ? `<span class="ring" style="left:${(100 * (pick.sample[0] + 0.5)) / w}%;top:${(100 * (pick.sample[1] + 0.5)) / h}%"></span>`
      : "";
    const layer =
      `<svg viewBox="0 0 1000 1000" preserveAspectRatio="none"><g fill="none" stroke="#fffbea" stroke-width="3.3">${points}</g><g fill="${mark}" fill-opacity=".09" stroke="${mark}" stroke-width="1.25">${points}</g></svg>` +
      (frame?.prompt && frame.mode === "detail"
        ? `<div class="cut">${frameOutline(size, frame)}</div>`
        : "") +
      pin(p) +
      ring;
    return mode(
      index + 1,
      `<em style="background:${mark}">${p.id}</em><span>${esc(p.cue)} · ${esc(g.tone ?? "")}色${esc(g.label)}<small>${esc(g.layer ?? "")}　${tag}${hint ? " · " + esc(hint) : ""}</small></span>${usable ? `<b style="background:${safeColor(pick.color)}"></b>` : ""}`,
      layer,
      frame ? proof(item, frame) : "",
    );
  });
  const noClothes = people.filter((p) =>
    regions.every((g) => g.owner !== p.id),
  );
  const all = mode(
    0,
    "全部人物 · " +
      people.length +
      " 人" +
      (noClothes.length
        ? "（" + noClothes.map((p) => p.id + " 号").join("、") + "未定位衣物）"
        : ""),
    people.map(pin).join(""),
    framed
      ? `<div class="proof"><strong>人物总览</strong><small>选一件衣物<br>查看它的题面</small></div>`
      : "",
  );
  return `${rules}<div class="costume${framed ? " framed" : ""}" id="who-${esc(folder)}" style="--rows:${1 + regions.length};--ratio:${ratio};--width:${ratio * 420}px;--mobile:${ratio * 330}px;--height:${Math.min(295, 235 / ratio)}px"><div class="paper"></div><div class="ink"><img loading="lazy" alt="${esc(item.name)}" src="${esc(thumbnail)}"></div>${all + buttons.join("")}</div>`;
}

export function sceneBook(
  items: Illustrated[],
  palette: (Swatch & { folder: string })[],
) {
  const rows = items
    .filter((i) => i.scene)
    .sort(
      (a, b) =>
        Number(a.selection?.keep === false) -
        Number(b.selection?.keep === false),
    );
  if (!rows.length) return "";
  const n = rows.reduce((s, i) => s + i.scene!.people.length, 0);
  const m = rows.reduce((s, i) => s + i.scene!.regions.length, 0);
  return `<div class="scene-book"><h3>人物与衣物　${n} 人 · ${m} 件</h3><p>点衣物看它穿在谁身上。数字标人，细线勾出可见布面，白圈标出取色点。轮廓由 AI 估计。${rows.some((r) => r.frames?.length) ? " 左侧对照全画，右侧预览无标记题面。" : ""}</p>${rows
    .map((r, j) => {
      const scene = r.scene!;
      const primary = palette.find((p) => p.folder === r.folder)?.garment
        ?.index;
      return `<details${j === 0 && r.selection?.keep !== false ? " open" : ""}><summary>${esc(r.name)}<small>${scene.people.length} 人　${scene.regions.length} 件　${r.selection?.keep === false ? "跳过" : primary === undefined ? (r.swatches.some(usableDye) ? "仅有备选" : "未出题") : "首选 · " + esc(scene.regions[primary].wearer!.cue) + " · " + esc(scene.regions[primary].tone ?? "") + "色" + esc(scene.regions[primary].label)}</small>${r.reason ? `<span class="concern">${esc(r.reason)}</span>` : ""}</summary>${sceneView(r, primary)}</details>`;
    })
    .join("")}</div>`;
}

// A card can refer to an alternate layer. Opening just the picture leaves
// the previous radio selection visible, putting the ring on the wrong item.
// Keep self-contained since the exported local HTML also binds this function.
export function followSwatch(event: MouseEvent) {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>(".dyes a[data-layer]");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  const picture = document.getElementById(link.hash.slice(1));
  const box = picture?.closest("details");
  const layer = picture?.querySelectorAll<HTMLInputElement>(
    'input[type="radio"]',
  )[Number(link.dataset.layer)];
  if (box && layer) {
    box.open = true;
    layer.checked = true;
  }
}
