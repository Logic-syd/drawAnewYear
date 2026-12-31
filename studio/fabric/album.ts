// The candidate sheet uses the clean PNGs and crop-local sample coordinates
// from the actual ZIP. It works offline, with no scripts or image requests
// outside the unpacked folder. Do not copy the thumbnail or reselect a point.
import type { Textile } from "./texture.ts";
import { phoneBox } from "../autoFrame.ts";

type Pick = Textile & {
  web?: import("../screening/colour.ts").Proof;
  folder: string;
  source: string;
  title?: string;
  questionId?: string;
  artworkId?: string;
};
const text = (value: string) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function titleFor(p: Pick) {
  if (p.title) return p.title;
  const nodes = p.source.split(/[\\/]/).filter(Boolean);
  const stem =
    nodes
      .pop()
      ?.replace(/\.(jpe?g|webp|png)$/i, "")
      .trim() || "";
  return (
    (/^(原图|原画|original)$/i.test(stem) ? nodes.pop() : stem) ||
    stem ||
    "第 " + p.folder + " 幅"
  );
}
function card(p: Pick, directory: string) {
  const { frame: f, color, recipe } = p;
  if (!f?.localSample || !f.file) throw Error("缺少题图或取色点");
  const [, , width, height] = f.focus;
  const [x, y] = f.localSample;
  if (!/^#[0-9A-F]{6}$/i.test(color) || !Number.isFinite(p.score))
    throw Error("无效原色或分数");
  if (
    ![width, height, x, y].every(Number.isInteger) ||
    x < 0 ||
    y < 0 ||
    x >= width ||
    y >= height
  )
    throw Error("白圈超出题图");
  if (
    !/^\d+\/(?:frames\/\d+|image)\.png$/.test(f.file) ||
    !f.file.startsWith(p.folder + "/")
  )
    throw Error("题图路径错误");
  const file = directory + f.file;
  const title = text(titleFor(p));
  const scale = Math.min(phoneBox.width / width, phoneBox.height / height);
  const r = 7 / scale;
  const counts = [...new Set(recipe)].map(
    (ink) => text(ink) + " × " + recipe.filter((t) => t === ink).length,
  );
  return `<article data-question="${text(p.questionId ?? p.artworkId ?? p.folder)}">
    <h3>${title}</h3>
    <div class="picture">
    <div class="frame" style="--ratio:${width / height}">
      <img alt="${title}，${text(f.prompt)}" src="${file}" width="${width}" height="${height}">
      <svg aria-hidden="true" viewBox="0 0 ${width} ${height}">
        <circle cx="${x + 0.5}" cy="${y + 0.5}" r="${r}" stroke="#20150c" stroke-opacity=".75" stroke-width="${4.2 / scale}"/>
        <circle cx="${x + 0.5}" cy="${y + 0.5}" r="${r}" stroke="#fff" stroke-width="${2.4 / scale}"/>
      </svg>
    </div>
    </div>
    <div class="ask">${text(f.prompt)}</div>
    <div class="answer">
      <div class="dye" style="background:${color}"></div>
      <div class="key"><b>${color}</b><span>${recipe.length} 笔</span></div>
      ${p.web?.status === "review" ? "<p>白圈内的颜色有深浅，建议复核。</p>" : ""}
      <details>
        <summary>看参考配方</summary>
        <p>${counts.join("　")}</p>
        <p>${p.web ? "网页调色 0.2 · " : ""}轻点 ${recipe.length} 笔，契合度 ${p.score}%。</p>
        <p>圈心像素坐标（${x}，${y}），从题图左上角的（0，0）计起。</p>
      </details>
    </div>
  </article>`;
}
export function questionAlbum(
  styles: string,
  added: Pick[],
  extras: Pick[] = [],
  version = "1.1",
) {
  const special = extras.length > 0;
  const block = (
    heading: string,
    note: string,
    items: Pick[],
    path: string,
  ) => `<section>
    <div class="row"><h2>${heading}</h2><p>${note}</p></div>
    <div class="paintings" style="--cols:${special ? items.length : 4}">${items.map((t) => card(t, path)).join("")}</div>
    </section>`;
  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>妈妈的新衣 · ${added.length + extras.length} 道候选题</title>
<style>${styles}</style></head>
<body><header><div>
<span><i>丹</i> 丹青工坊　${text(version)}　/　妈妈的新衣</span>
<h1>从古画里找衣色</h1>
<p>白圈标出取色的位置。题图下方的色条，取自圈心的原画色。</p>
</div></header>
<main>
<input type="checkbox" id="hide"><label for="hide">隐藏答案</label>
<input type="checkbox" id="plain"><label for="plain">隐藏白圈</label>
${special ? block("新增画作", added.length + " 幅新画，各选一件显眼的衣物。", added, "新增画作/") : block("本批推荐", added.length + " 幅画，各选一件衣物。", added, "")}
${special ? block("同画备选", new Set(extras.map((p) => p.artworkId)).size + " 幅已经出过题的画，还能再找出 " + extras.length + " 件衣物。", extras, "同画备选/") : ""}
<footer>${special ? "候选题 · 原图第三轮　/　" : ""}保留原画色，参考配方均可调至 99% 或以上。${special ? "这些题尚未加入游戏。" : "白圈仅供查看，导出的 PNG 不带标记。"}</footer>
</main></body></html>`;
}
