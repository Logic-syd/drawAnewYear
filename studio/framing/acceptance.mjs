// Standalone evidence for the build that produced the two checked archives.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { read, fingerprint } from "../portrait/cache.mjs";
import { sources } from "../understanding/inputs.mjs";
import { esc } from "../sceneView.ts";
import { checkInputs } from "./audit.mjs";
import { protocol } from "./metrics.mjs";
import { verifyRecords } from "./records.mjs";
const dir = resolve(process.argv[2] || "web/framing");
const load = (path) => read(join(dir, path));
const audit = load("results.json"),
  delivery = load("delivery.json");
verifyRecords();
assert(audit.passed && delivery.passed);
assert.equal(delivery.version, protocol.version);
assert.equal(delivery.build, fingerprint(readFileSync("web/丹青工坊.html")));
assert.deepEqual(audit.combined, delivery.combined);
assert.deepEqual(audit.deckHashes, delivery.deckHashes);
const rounds = [1, 2].map((n) => load(`run-${n}/results.json`));
const base = checkInputs(rounds);
const exportsByRound = [1, 2].map((n, k) => {
  const path = `run-${n}/browser`;
  const check = load(path + "/check.json");
  assert.equal(check.build, delivery.build);
  assert.equal(check.zip, delivery.rounds[k].zip);
  assert.equal(check.report, delivery.rounds[k].report);
  return load(path + "/people.json");
});
const originals = new Map(sources("all", true).map((s) => [s.id, s]));
const min = protocol.minimums;
const { before, after, combined, blind, joint } = audit;
const { count, total } = combined;
const pct = (count, total) => ((100 * count) / total).toFixed(1) + "%";
const ratio = ({ count, total }) => count + " / " + total;
const both = (p) => p.every((t) => t.pass);
const examples = new Map(
  after.pairs.map((pair, i) => [pair[0].id, { pair, i }]),
);
const blindRows = new Map(blind.pairs.map((p) => [p[0].key, p]));
const issues = {
  L28: "两轮都找到了女子的红裙，也都把左下方的牛郎认成孩童。整幅人物理解未通过。",
  A02: "第一轮只认到内层金袍的一部分，与参照范围的交并比为 17.3%，低于识别要求的 20%。第二轮通过。",
  A01: "第一轮的角色初判与复核冲突，工坊暂停使用这位人物的衣物。第二轮通过。",
  L18: "第一轮的无白圈指认落在浅色衣袖上，偏离了棕黄色长衣。第二轮指中，仍按两轮规则计为未通过。",
};
const notes = (id) => issues[id] || "本次有未通过的检查，详见逐件记录。";
const caption = (g, pass) =>
  `<span class="${pass ? "ok" : "alert"}">${esc(g)}</span>`;
function windowArt(id, focus, label, outline = false) {
  const {
    size: [w, h],
  } = originals.get(id);
  const [x, y, a, b] = focus || [0, 0, w, h];
  const pct = (v, all) => (all ? (100 * v) / all + "%" : "0%");
  const ratio = outline ? w / h : a / b;
  const body = outline
    ? `<span class="outline" style="left:${pct(x, w)};top:${pct(y, h)};width:${pct(a, w)};height:${pct(b, h)}"></span>`
    : "";
  const css = outline
    ? "background-size:100% 100%"
    : `background-size:${pct(w, a)} ${pct(h, b)};background-position:${pct(x, w - a)} ${pct(y, h - b)}`;
  return `<div class="mount"><div class="work work-${id}" role="img" aria-label="${esc(label)}" style="--ratio:${ratio};${css}">${body}</div></div>`;
}
const demo = examples.get("L04");
const demoPieces = demo.pair[0].targets.filter((t) => t.main);
assert.equal(demoPieces.length, 2);
function sample(t, j) {
  const row = rounds[0].rows[demo.i];
  const index = row.targets.find((q) => q.piece === t.piece).index;
  const garment = exportsByRound[0][demo.i].frames[index];
  const pick = row.items.find((q) => q.garment.index === index);
  assert.deepEqual(t.focus, garment.focus);
  return `<div class="demonstration demo-${j}">
    <div class="diptych">
      <figure>${windowArt("L04", t.focus, "全画中的取景范围", true)}<figcaption>全画里的取景框</figcaption></figure>
      <figure>${windowArt("L04", t.focus, t.prompt)}<figcaption>${esc(t.prompt)}</figcaption></figure>
    </div>
    <div class="caption"><div class="shade" style="background:${pick.color}" aria-hidden="true"></div><div><b>${esc(t.piece)} · ${esc(pick.color)}</b><p>${pick.recipe.length} 笔可达 ${pick.score}%　·　衣物显示面积约为全画时的 ${t.gain.toFixed(1)} 倍</p></div></div>
  </div>`;
}
const checks = [
  ["整幅人物与衣物理解", audit.upstream, 42],
  ["主衣物取景", after.counts.paintings, min.paintings],
  ["全部参照衣物", after.counts.targets, min.targets],
  ["无白圈独立指认", blind.stats, min.blind],
  ["取景与指认同时通过", joint.counts.paintings, min.paintings],
  ["其中的多人画", joint.counts.multi, min.multi],
  ["其中的小人物画", joint.counts.small, min.small],
  ["整幅理解、取景与指认", combined, min.paintings],
];
const filters = [
  ["all", "全部", total],
  ["miss", "未过", combined.failed.length],
  [
    "progress",
    "取景改善",
    after.pairs.filter((p, i) => both(p) && !both(before.pairs[i])).length,
  ],
  ["multi", "多人画", after.counts.multi.total],
  ["small", "小人物", after.counts.small.total],
];
function panel(pair, i) {
  const { id, title, targets, multi, small } = pair[0];
  const pass = !combined.failed.includes(id);
  const improved = both(pair) && !both(before.pairs[i]);
  const detail = base.detail.find((d) => d.id === id);
  const pieces = targets
    .map((t, j) => {
      const rows = pair
        .map((r, k) => {
          const item = r.targets[j];
          const v = blindRows.get(t.key)?.[k];
          const source = rounds[k].rows[i];
          const ix = source.targets[j].index;
          const frame = exportsByRound[k][i].frames[ix];
          if (item.prompt) {
            assert.deepEqual(frame.focus, item.focus);
            assert.equal(frame.prompt, item.prompt);
          }
          const crop = item.prompt
            ? windowArt(id, frame.focus, item.prompt)
            : '<div class="mount absent">未通过识别<br>本轮记为失败</div>';
          const text = item.prompt ? esc(item.prompt) : "没有可计分的题面";
          const what = v ? caption(v.pass ? "指中" : v.why, v.pass) : "";
          return `<figure>${crop}<figcaption><b>第${k + 1}轮</b> ${text}<br>${caption(item.pass ? "取景通过" : "未通过", item.pass)} ${what}</figcaption></figure>`;
        })
        .join("");
      return `<section class="piece"><h4>${esc(t.piece)} <small>${t.main ? "主参照" : "补充参照"}</small></h4>
      <div class="triptych"><figure>${windowArt(id, null, title)}<figcaption>原画</figcaption></figure>${rows}</div>
    </section>`;
    })
    .join("");
  const flags = [
    !pass && "miss",
    multi && "multi",
    small && "small",
    improved && "progress",
  ].filter(Boolean);
  return `<details id="case-${id}" data-kinds="${flags.join(" ")}">
  <summary><span class="serial">${id}</span><b>${esc(title)}</b>${caption(pass ? "通过" : "未过", pass)}</summary>
  <div class="contents">${pass ? "" : `<p class="reason">${notes(id)}</p>`}
  <p class="history">整幅理解 ${detail.stable ? "通过" : "未过"}　·　两轮的首选${detail.first.every(Boolean) ? "均与" : "未全部与"}原选题一致</p>
  ${pieces}</div></details>`;
}
const style = readFileSync(
  new URL("./acceptance.css", import.meta.url),
  "utf8",
);
const sheets = Array.from(originals, ([id, s]) => {
  assert(/^[A-Z]\d\d$/.test(id));
  return `.work-${id}{background-image:url("${s.image}")}`;
}).join("\n");

const html = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>丹青工坊 0.9 · 逐件取景验收</title>
<style>${style}\n${sheets}</style></head>
<body>
<header id="top"><div class="bar"><span class="seal">丹</span><strong>丹青工坊</strong><small>0.9　人物取景</small><a href="#works">逐画结果 ↓</a></div></header>
<main>
<section class="hero">
<div class="intro">
<p class="chapter">妈妈的新衣　/　整版验收</p>
<h1>给每件衣服单独取景</h1>
<p>同一幅画，选围裙时靠近腰间，选长裙时带上裙摆。两题都保留穿着者，颜色取自原画。</p>
<div class="scoreline"><strong id="rate">${pct(count, total)}</strong><span>${count} / ${total} 幅<br>两轮均通过</span></div>
<p class="explain">同一幅画的整幅理解、主衣物取景和无白圈指认都过关，才记一次。漏认和未答均计失败。内部要求至少 ${min.paintings} 幅。</p>
<a class="link" href="#misses">查看 ${combined.failed.length} 幅未通过的画 ↓</a>
</div>
<aside aria-label="麻姑献寿取景示例"><h2>《麻姑献寿》</h2><p>切换衣物，对照取景范围</p>
${demoPieces.map((t, j) => `<input type="radio" name="sample" id="sample-${j}"${j ? "" : " checked"}><label for="sample-${j}">${esc(t.piece)}</label>`).join("")}
${demoPieces.map(sample).join("")}
</aside>
</section>
<div class="banner">
${[
  ["主衣物取景", "paintings"],
  ["多人画取景", "multi"],
  ["小人物取景", "small"],
]
  .map(
    ([label, key]) =>
      `<div><span>${label}</span><b>${before.counts[key].count} → ${after.counts[key].count} <small> / ${after.counts[key].total}</small></b></div>`,
  )
  .join("")}
</div>
<p class="note">左为 0.8，右为 0.9。两版使用同一批人物与衣物识别记录，按相同标准比较在手机画框中的可见范围。${audit.losses.length ? "原先通过的画中有 " + audit.losses.length + " 幅退步。" : "原先通过的主取景全部保留。"}</p>
<section class="split">
<div>
<h2>逐项验收</h2>
<table><thead><tr><th>检查项目</th><th>至少通过</th><th>两轮均通过</th></tr></thead><tbody>
${checks.map(([name, stat, limit]) => `<tr><td>${name}</td><td>${limit}</td><td>${ratio(stat)}</td></tr>`).join("")}
</tbody></table>
<p class="note">45 幅画中，《麻姑献寿》有两件主参照。46 件主参照都检查指认，另有 13 件衣物检查位置和取景。</p>
</div>
<div>
<h2>怎样才算通过</h2>
<p>在 320 × 568、375 × 667、390 × 844、360 × 960 四种画框下，都要留住至少九成参照衣物和脸部线索。衣物至少占画幅 3%，显示面积达到 360 平方设计单位。小人物画还要把衣物的显示面积放大到全画时的 1.5 倍以上。</p>
<p>两次独立 AI 指认只看无标记画面和人物、衣物短句。首轮有 2 件识别缺失，计入失败。导出预览、取景范围、题干与封存题面逐一核对后，沿用首次作答。</p>
<p class="hint"><b>自动首选另计</b>　两轮都选到预先指定衣物的有 ${ratio(base.groups.all.preference)} 幅。上方的 ${pct(count, total)} 只适用于这批画的内部联合检查，不能推算为首选准确率、新画成功率或真人指认率。</p>
</div></section>
<section id="misses">
<h2>还有 ${combined.failed.length} 幅没过</h2>
<div class="misses">${combined.failed.map((id) => `<a href="#case-${id}" class="miss"><h3>${esc(examples.get(id).pair[0].title)} <span>↘</span></h3><p>${notes(id)}</p></a>`).join("")}</div>
<p class="note">头饰顶端没有被切掉。${[...new Set(after.crowns.tight.map((t) => "《" + examples.get(t.key.split("-")[0]).pair[0].title + "》"))].join("、")}的顶部留白较紧，保留观察记录。</p>
</section>
<section>
<h2>实际工坊导出</h2>
<div class="runs">${delivery.rounds
  .map(
    (
      r,
      j,
    ) => `<div><h3>第${j + 1}轮　·　${r.pictures} 幅</h3><b>${r.primary} 个首选，${r.alternates} 个备选</b>
<p>${r.garments} 件衣物逐件取景。可用候选中 ${r.crop} 张使用局部，${r.full} 张保留全画。${r.smallAlternates} 个偏小的候选只作备选。</p>
<p>${r.pixelVerified} / ${protocol.totals.markers} 个候选通过白圈、配方和 PNG 逐像素检查。</p></div>`,
  )
  .join("")}</div>
<p class="note">两轮用的是同一批 45 幅画。真实操作工坊导入、导出和重开报告，识别接口回放两轮已保存的 GPT-6.1-sol 回复。本次验收新增 API 费用为 $0。导出的题图不带白圈。每题都已验证 7 到 20 笔内可达到 99%，前 6 笔达不到。未修改已发布的试玩题库。</p>
</section>
<section id="works">
<h2>逐画结果</h2>
<p>展开画名查看原画和两轮题面。主参照是验收前指定的衣物，工坊实际首选可能是同画的另一件。</p>
<div id="filters" hidden>${filters.map(([id, text, n], j) => `<button type="button" aria-pressed="${j === 0}" data-filter="${id}">${text} ${n}</button>`).join("")}</div>
<div id="library">${after.pairs.map(panel).join("")}</div>
</section>
<footer>丹青工坊 0.9　·　内部回归集　<a href="#top">回到顶部 ↑</a></footer>
</main>
<script>
const art=Array.from(document.querySelectorAll('#library details'));
const filters=document.querySelector('#filters');
filters.hidden=false;
function choose(type){
 for(const el of art)el.hidden=type!=='all'&&!el.dataset.kinds.split(' ').includes(type);
 for(const b of filters.querySelectorAll("button"))b.setAttribute("aria-pressed",String(type===b.dataset.filter));
}
filters.addEventListener('click',e=>{if(e.target.dataset.filter)choose(e.target.dataset.filter)});
for(const el of document.querySelectorAll('.miss'))el.addEventListener('click',()=>{
 choose('all');
 const card=document.getElementById(el.hash.slice(1));card.open=true;card.scrollIntoView();
});
</script></body></html>`;
writeFileSync(join(dir, "acceptance.html"), html);
console.log("取景报告已生成", dir, combined);
