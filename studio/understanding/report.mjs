import { sceneView, esc, sceneCSS } from "../sceneView.ts";

const fraction = (m) => (m.total ? m.count + " / " + m.total : "—");
const percent = (m) =>
  m.total ? Math.round((m.count / m.total) * 1000) / 10 + "%" : "—";
const price = (n) => (n === null ? "未提供" : "$" + n.toFixed(3));
const names = { development: "回归集", holdout: "留出集", all: "合计" };
// The reference geometry is rendered only in the evaluator. Neither the
// application nor the blind-study page receives any of these contours.
function guide(reference, index) {
  const shapes = reference.polygons
    .map(
      (poly) =>
        `<polygon points="${poly.map((v) => v.join(",")).join(" ")}" vector-effect="non-scaling-stroke" />`,
    )
    .join("");
  return `<button class="compare" data-index="${index + 1}" aria-pressed="false" aria-label="叠看${esc(reference.piece)}的参照范围">叠看参照</button><template><svg class="truth" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="#291608" stroke-width="3.3" stroke-dasharray="6 4">${shapes}</g><g fill="none" stroke="#ffdf68" stroke-width="1.7" stroke-dasharray="6 4">${shapes}</g></svg></template>`;
}
function evidence(r, t, i) {
  const match = t.same ?? t;
  const matched = r.regions[match.index];
  const who = r.persons[t.person].name;
  const correct = r.roles.targets[i];
  const finding = !t.correct
    ? t.reason
    : !correct
      ? "角色不符"
      : t.layer === false
        ? "层次不符"
        : "命中";
  const seen = matched
    ? `${esc(matched.tone + matched.label)} · ${(match.iou * 100).toFixed(1)}%`
    : "未找到";
  return `<div class="target"><div><b>${esc(t.piece)}</b><small>${esc(who)} · ${t.main ? "主参照" : "扩展参照"}</small>${guide(r.ref.targets[i], match.index)}</div><div>${seen}<small>${t.layer === false ? "层次未通过" : t.layer ? "叠穿层次正确" : "与参照重叠的区域"}</small></div><div class="${correct && t.layer !== false ? "ok" : "warn"}">${esc(finding)}<small>${t.ready ? "有符合要求的取色点" : "未取得参照内的可用色"}</small></div></div>`;
}
// A painting can have more than one accepted subject, e.g. an apron and
// a skirt. Require all steps to concern one and the same garment in a run.
function subjectStep(r) {
  let step = 0;
  for (const [i, t] of r.targets.entries()) {
    if (!t.main || !r.roles.targets[i] || t.layer === false) continue;
    if (
      t.ready &&
      r.first &&
      r.items.some(
        (p) => p.primary && p.target === i && p.usable && !p.notes.length,
      )
    )
      return 3;
    step = Math.max(step, t.ready ? 2 : 1);
  }
  return step;
}
const stepDescription = [
  "主参照的衣物或穿着者未通过识别",
  "认对了主参照，未取得参照范围内的合格色",
  "主参照有合格色，留在备选",
  "主参照有合格色，排在首选",
];
function pageRow(r, image, turn) {
  const primary = r.items.find((p) => p.primary);
  const flags = [
    ...r.roles.people
      .filter((p) => !p.correct)
      .map(
        (p) =>
          p.name +
          (p.predicted === "意见冲突"
            ? " · 两次角色判断不一致"
            : p.predicted
              ? " · 判成了" + p.predicted
              : " · 未识别"),
      ),
    ...r.extra.map((p) => "多报人物 " + p),
    ...r.alerts,
    ...(r.error ? [r.error] : []),
  ];
  const status = r.roles.full ? "整幅通过" : "未通过";
  const outcome = primary
    ? primary.garment.wearer.cue +
      " · " +
      primary.garment.tone +
      "色" +
      primary.garment.label
    : "未出题";
  const tag = r.verification?.roles
    ? `<p class="aux">全画角色复核　${r.verification.roles.map((v, i) => r.verification.ids[i] + " 号 · " + esc(v.kind) + "　" + esc(v.clue)).join("　／　")}</p>`
    : r.verification?.verdicts
      ? `<p class="aux">局部复看　${r.verification.ids.map((id, i) => id + " 号 · " + esc(r.verification.verdicts[i])).join("　")}</p>`
      : "";
  const note = r.legacy
    ? "原出题首选" +
      (r.prior.first ? "命中" : "未命中") +
      "，本次" +
      (r.first ? "命中" : "未命中")
    : r.split === "development"
      ? "原暂缓组，计入理解验收，仍待制题复核。"
      : "仅作人物与衣物验证，首选供参考。";
  return `<details class="record" id="pic-${r.id}" data-group="${r.split}" data-miss="${+!r.roles.full}" data-choice="${+!r.first}" data-multi="${+(r.persons.length > 1)}" data-stacked="${+r.targets.some((t) => t.layer !== null)}">
  <summary><span class="code">${r.id}</span><span class="title">${esc(r.title)}<small>${names[r.split]}　${r.people.length} 人　${r.regions.length} 件</small></span><span class="selection">${primary ? `<i style="background:${primary.color}"></i>` : ""}${esc(outcome)}</span><span class="${r.roles.full ? "ok" : "warn"}">${status}</span><span class="arrow">＋</span></summary>
  <div class="content">
  ${turn !== null ? `<div class="round-visit"><strong>第${turn + 1}轮</strong><button class="visit" data-round="${1 - turn}" data-id="pic-${r.id}">看这幅的第${2 - turn}轮 ↗</button></div>` : ""}
  ${flags.length ? `<p class="warn">${esc(flags.join("　"))}</p>` : ""}
  <button class="clear-guide" hidden>金色虚线为参照，点此隐藏</button>
  ${sceneView({ name: r.title, folder: r.id, scene: r, size: r.size, thumbnail: image, swatches: r.items }, r.primary)}
  ${tag}
  <div class="ruleline">参照核对 <span>中列标注轮廓交并比，金色虚线为参照</span></div>
  ${r.targets.map((t, i) => evidence(r, t, i)).join("")}
  <p class="aux"><b class="subject">${stepDescription[subjectStep(r)]}。</b> ${esc(note)}${r.ref.note ? "　" + esc(r.ref.note) : ""}</p>
  ${primary ? `<div class="recipe"><i style="background:${primary.color}"></i> 首选　${primary.color}　${primary.recipe.length} 笔 · ${primary.score}%<small>${esc(primary.recipe.join(" · "))}</small></div>` : ""}
  </div></details>`;
}

const css = `
*{box-sizing:border-box}
:root{--ink:#153b36;--paper:#f6f1e7;--line:#ded5c4;--muted:#666b5c;--rust:#9c381e;--serif:"Noto Serif CJK SC","Songti SC",serif}
body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.65 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{width:min(1040px,94%);margin:26px auto 80px}
header{background:#113f38;color:#fff4d8;border-radius:12px;padding:27px 32px 25px;position:relative;overflow:hidden}
header:before{content:"";position:absolute;inset:7px;pointer-events:none;border:1px solid #d6bc7547;border-radius:7px}
.eyebrow{letter-spacing:.13em;color:#d9c58f;font:600 14px/1.7 var(--serif)}
h1,h2{font-family:var(--serif);font-weight:600;margin:0}
h1{font-size:clamp(23px,3.8vw,35px);margin:6px 0 17px}
h2{font-size:22px}
header h1 span{display:inline-block;background:#ab3920;color:#ffefc3;font:500 13px var(--serif);padding:4px 8px;vertical-align:middle;border:1px solid #f1d0a6;border-radius:3px;margin-left:10px;letter-spacing:1px}
.totals{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
.totals strong,.totals small{display:block}
.totals>div{border-left:1px solid #ddce9c55;padding-left:17px}
.totals strong{font:500 clamp(31px,4.2vw,48px)/1.3 Georgia,serif}
.totals small{color:#d2dfd3}
.panel,.records{margin:16px 0 0;background:#fffdf7;border:1px solid var(--line);border-radius:11px;padding:20px 24px}
p{margin:6px 0 12px}
p:last-child{margin-bottom:0}
.aux,.ruleline span,.target small,.recipe small,.title small,.sub{font:13px/1.65 system-ui;color:var(--muted)}
.target small,.recipe small,.title small{display:block}
.warn,.warn b{color:#a03920}
.ok{color:#116953}
a{color:inherit;text-underline-offset:3px}
table{width:100%;border-collapse:collapse;font-size:14px;text-align:right}
th,td{border-bottom:1px solid #e7e2d5;padding:8px 0 8px 8px}
th:first-child,td:first-child{padding-left:0;text-align:left}
th{font-weight:500;color:var(--muted)}
td small{font-size:12px;color:var(--muted);padding-left:8px}
tr:first-child td{font-weight:600;color:var(--ink)}
.split{display:grid;grid-template-columns:1.55fr 1fr;gap:25px}
.notes{border-left:1px solid var(--line);padding-left:22px}
.notes .list{font-size:14px;display:grid;gap:6px;margin-top:8px}
.notes .list a{display:block}
.ruleline{font-weight:600;margin:14px 0 4px;display:flex;justify-content:space-between;align-items:center;gap:5px}
.record{border-top:1px solid var(--line)}
summary{cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
.record>summary{display:grid;grid-template-columns:42px minmax(0,1.15fr) minmax(0,1fr) 78px 22px;gap:10px;align-items:center;padding:12px 0}
.title{font:600 17px var(--serif);overflow-wrap:anywhere}
.title small{margin-top:5px}
.selection,.recipe{font-size:14px}
i{display:inline-block;vertical-align:middle;border-radius:50%;height:19px;width:19px;margin-right:8px;border:1px solid #0001}
.code{font:14px Georgia;color:#886745}
.content{padding-bottom:18px}
.record[open] .arrow{transform:rotate(45deg)}
.arrow{font-size:21px;text-align:center}
.target{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:10px 0;border-top:1px solid #ebe4d6;font-size:14px}
.recipe{background:#f4efe4;border-radius:5px;padding:10px 13px}
nav{display:flex;flex-wrap:wrap;gap:6px;padding:8px 0 14px;align-items:center}
button{color:var(--ink);font:14px system-ui;background:#fffdf7;border:1px solid var(--line);padding:8px 14px;border-radius:20px;cursor:pointer}
button[aria-pressed=true]{color:white;background:#15493f;border-color:#15493f}
button:hover{border-color:var(--ink)}
.target .compare,.clear-guide{font-size:12px;padding:4px 8px;border-radius:4px;margin-top:3px}
.clear-guide{color:#623e14;background:#fff2c2;border-color:#d6b77c}
.costume .ink .truth{z-index:1}.costume .ink .pin,.costume .ink .ring{z-index:2}
#found{margin-left:auto;font-size:13px;color:var(--muted)}
[hidden]{display:none!important}
:target{scroll-margin:20px}
.method summary{font-weight:600;font-size:16px}
.method summary:after{content:" ＋";color:var(--rust)}
.method[open] summary:after{content:" −"}
.method p{font-size:14px;color:#42594e}
.cases{display:flex;gap:6px;flex-wrap:wrap}
.cases button{font-size:13px;border-radius:6px;max-width:100%;padding:5px 9px;text-align:left}
.round-visit{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;font-size:14px}.round-visit button{font-size:13px;padding:5px 10px}
.fault{font-size:14px;padding:8px 0;border-bottom:1px solid #e8dfd0}
.fault button{padding:4px 8px;font-size:12px;margin:6px 6px 5px 0}
#turn{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:26px 0 0}
#turn h2{margin-right:5px}
#turn .tabs{display:flex;gap:5px}
#turn a{font-size:13px;margin-left:auto}
#turn button{padding:6px 14px}
@media(max-width:780px){
.split{grid-template-columns:100%;gap:16px}
.notes{padding-left:0;border-left:none}
.totals{grid-template-columns:1fr 1fr}
.panel,.records{padding:16px}
.record>summary{grid-template-columns:32px 1fr auto 18px;font-size:13px;gap:6px}
.selection{display:none}.code{font-size:12px}
}
@media(max-width:560px){
header{padding:22px 18px}
.eyebrow{letter-spacing:.04em;font-size:12px}
.totals{gap:13px 10px;font-size:13px}.totals>div{padding-left:8px}
.totals small{font-size:12px}h1 span{margin-left:4px!important}
.panel,.records{padding:13px 11px}h2{font-size:19px}
table{font-size:13px}td small{padding-left:0;display:block;font-weight:400}
td:first-child{max-width:86px}th,td{padding:6px 2px}
.title{font-size:15px}
.title small{font-size:11px}.target{font-size:13px;gap:5px}
.target small,.ruleline span{font-size:11px}button{font-size:13px;padding:7px 10px}
}
`;
const script = `
let active=0, destination;
function bind(){
const records=[...document.querySelectorAll('.record')];
const buttons=[...document.querySelectorAll('nav button')];
function select(key){
 let n=0;
 for(const r of records){
   r.hidden=!(key==='all'||r.dataset.group===key||r.dataset[key]==='1');
   if(!r.hidden)n++;
 }
 for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.view===key));
 document.querySelector('#found').textContent=n+' 幅';
}
function jump(){
 const r=records.find(r=>r.id===location.hash.slice(1));
 if(r){select('all');r.open=true;r.scrollIntoView({block:'start'})}
}
buttons.forEach(b=>b.onclick=()=>select(b.dataset.view));
destination=jump;
document.querySelectorAll('.list a').forEach(a=>a.onclick=()=>{if(a.hash===location.hash)jump()});
for(const row of records){
 const frame=row.querySelector(".costume");
 if(!frame)continue;
 const dismiss=row.querySelector(".clear-guide");
 const buttons=row.querySelectorAll(".compare");
 function reset(){
  frame.querySelector(".truth")?.remove();
  for(const btn of buttons)btn.setAttribute("aria-pressed","false");
  dismiss.hidden=true;
 }
 frame.onchange=reset;
 dismiss.onclick=reset;
 for(const btn of buttons)btn.onclick=()=>{
   const active=btn.getAttribute("aria-pressed")==="true";
   reset();
   if(active)return;
   const input=frame.querySelectorAll('input')[Number(btn.dataset.index)];
   if(input)input.checked=true;
   const overlay=btn.nextElementSibling.content.cloneNode(true);
   frame.querySelector(".ink").append(overlay);
   btn.setAttribute("aria-pressed","true");
   dismiss.hidden=false;
   dismiss.scrollIntoView({block:"start"});
 };
}
select('all');
}
bind();
const alternate=document.querySelector('#other');
const current=document.querySelector('#current');
function swap(next){
  if(next===active||!alternate)return;
  const frag=document.createDocumentFragment();
  while(current.firstChild)frag.append(current.firstChild);
  current.append(alternate.content);
  alternate.content.append(frag);
  for(const tab of document.querySelectorAll('.switch'))tab.setAttribute("aria-pressed",String(Number(tab.dataset.round)===next));
  active=next;
  bind();
}
if(alternate){
  for(const img of alternate.content.querySelectorAll('img[data-source]')){
    img.src=document.getElementById('pic-'+img.dataset.source).querySelector('img').src;
  }
  for(const button of [...document.querySelectorAll('[data-round]'),...alternate.content.querySelectorAll('[data-round]')]){
    button.onclick=()=>{
      swap(Number(button.dataset.round));
      if(button.dataset.id) {
        const hash='#'+button.dataset.id;
        if(location.hash===hash)destination();
        else location.hash=hash;
      }
    };
  }
}
window.addEventListener('hashchange',()=>destination());
destination();
`;
function roundPanel(result, images, combined) {
  const { groups, rows, baseline, usage } = result;
  const total = groups.all ?? groups[result.split],
    { main, other } = total;
  const paint = main.full;
  const groupKeys = Object.keys(groups);
  const basis = rows.flatMap((r) => r.targets);
  const grid = [
    ["full", "整幅含角色"],
    ["known", "人物角色"],
    ["dressed", "衣物含角色"],
    ["painting", "原标准整幅"],
    ["recall", "人物召回"],
    ["precision", "人物查准"],
    ["owner", "位置与归属"],
    ["joint", "衣物联合命中"],
    ["strict", "含扩展衣物"],
    ["multi", "原标准多人画"],
    ["layer", "叠穿层次"],
  ];
  const metric = (m, label) =>
    `<div>${label}<strong>${percent(m)}</strong><small>${fraction(m)}</small></div>`;
  const menu = [
    ["all", "全部"],
    ["miss", "未过整幅"],
    ["choice", "首选不同"],
    ["multi", "多人画"],
    ["stacked", "叠穿"],
    ...groupKeys.filter((k) => k !== "all").map((k) => [k, names[k]]),
  ];
  const failures = rows.filter((r) => !r.roles.full);
  const rowMap = new Map(images.map((i) => [i.id, i.image]));
  const frozen = !result.changes.length;
  const msg =
    groups.all && result.passed
      ? "达到本轮标准"
      : result.passed
        ? "本组达到标准"
        : "待复核";
  const simple = (m) => fraction(m) + "（" + percent(m) + "）";
  const bill =
    usage.scene.usd === null ||
    usage.zoom.usd === null ||
    usage.role.usd === null
      ? null
      : usage.scene.usd + usage.zoom.usd + usage.role.usd;
  const header = ` <header><div class="eyebrow">丹青工坊　0.8　／　妈妈的新衣　／　${result.repeat ? "同图第二次识别" : "首次识别"}</div><h1>人物与衣物验收<span>${msg}</span></h1>
 <div class="totals">${metric(paint, "整幅含角色")}${metric(main.known, "人物角色")}${metric(main.dressed, "衣物含角色")}${metric(other.primary.total ? other.primary : main.strict, other.primary.total ? "原题首选" : "含扩展衣物")}</div></header>
`;
  return `${combined ? "" : header}
 <section class="panel split"><div><h2>${combined ? (result.repeat ? "第二轮" : "第一轮") + " · " : ""}认全了人，也要认对衣服</h2><p class="aux">整幅须认全所有人物、不多报。每件指定衣物的穿着者、类别、色系、位置都要正确。前三行还加验角色，整幅同时检查已标的叠穿层次和扩展衣物。</p>
 <table><thead><tr><th>核对项</th>${groupKeys.map((key) => "<th>" + names[key] + "</th>").join("")}</tr></thead><tbody>${grid
   .map(
     ([k, label]) =>
       `<tr><td>${label}</td>${groupKeys
         .map((name) => {
           const m = groups[name].main[k];
           return `<td class="${m.pass === false ? "warn" : ""}">${percent(m)}<small>${m.total ? fraction(m) : ""}</small></td>`;
         })
         .join("")}</tr>`,
   )
   .join("")}</tbody></table>
 <p class="aux">沿用原题参照并按原图补充标注，覆盖 ${basis.length} 件指定衣物。扩展项另查同一人的其他衣层及配角。未逐件标注画中所有衣服。原标准分成人、孩童。加验再按原始人物说明区分女子与男子，角色不明的持剑者只核对位置。</p></div>
 <div class="notes"><h2>需要再看的 ${failures.length} 幅</h2>
 <div class="list">${failures.map((r) => `<a href="#pic-${r.id}">${r.id}　${esc(r.title)}</a><div class="aux">${esc(r.issues.join("。"))}</div>`).join("") || "这组没有漏项。"}</div>
 ${result.blockers.length ? `<p class="warn">${esc(result.blockers.join("。"))}</p>` : ""}
 <div class="ruleline">首选题</div>
 ${baseline.total ? `<p>旧版 ${fraction(baseline)}，本次 ${simple(other.primary)}。原首选新增命中 ${baseline.gains.length} 幅，退步 ${baseline.losses.length} 幅。</p>` : ""}
 <p class="aux">本组 ${fraction(other.preference)} 幅的第一道题与主参照一致。共 ${fraction(other.generated)} 幅有可用选题。衣物即使没有出题也检查识别结果，配方和排序单列。主参照中有 ${fraction(other.ready)} 件取得可用颜色。</p>
 ${baseline.lostItems.length ? `<p class="aux warn">旧版能识别或取色、本次没通过的衣物有 ${esc(baseline.lostItems.join("、"))}。</p>` : ""}
 <p class="aux">画中位置按粗轮廓核对。这里衡量选题所需的理解能力，不能据此推算像素级分割质量或玩家指认率。</p>
 </div></section>
 <details class="panel method"><summary>验收方法、配方与费用</summary>
 <p>使用 ${esc(result.model)} 识图。先送出缩略图与提示词。人物密集时另发一张局部拼图。其余画作若人数不超过 12 且识别到孩童、男子或身份不明者，另用全画与脸部位置核对角色。两次意见冲突时，暂停用此人的衣物出题，角色计错。模型看不到画名、评分标准、参照位置或预期色系。画面由你提供，本轮不做断代或出处核验。</p>
 <p>人物按脸部中心逐一配对，归一化至千分坐标后，欧氏距离不超过 60。原标准核对成人与孩童，持剑者年龄不明，只查位置。第一轮后发现，女子错判成男子会被主题筛选排除，因此补充角色加验。保留原结果，用事先记录的人物说明进行加验。人物角色按有明确身份的人数统计，漏检计错。错人、漏人、重复都影响整幅。人物召回分母是参照人数，查准分母是报出人数。</p>
 <p>衣物逐件一一匹配。沿用旧版 100 × 100 网格，轮廓交并比至少 20% 才算找到位置。定位与归属还要指向正确的人。联合命中再查衣类与色系。未检测也计入分母。同一匹配改用 30% 位置门槛，联合通过 ${basis.filter((t) => t.correct && t.iou >= 0.3).length} / ${basis.length} 件。</p>
 <p>按组要求人物召回、查准和衣物位置与归属各至少 95%，衣物联合与整幅通过各至少 90%。保留旧版 25 幅出题正例，另查原首选至少 90%。回归画中的 5 幅暂缓图也计入整幅验收。${frozen ? "留出测试前已固定提示词、参照、识别和计分代码。首次识别后追加角色检查。复测回归集时修正了披挂下唯一上衣的层次判定，调整了同画近色与外罩的排序，再将两轮记录全部回放。排序调试只用回归集。A01 触发了补充角色复核的开发，因此现在的留出分组属于同图回放，不能当作完全独立的新样本。" : "有代码或参照与记录不一致，请检查版本。"}样本量有限，所有结果为本批实测。${result.human?.ballots ? `盲测有效答卷 ${result.human.ballots} 份，指认 ${fraction(result.human.metrics.hit)} 次，三秒内指认 ${fraction(result.human.metrics.fast)} 次。盲测单列，不计入模型识别率。` : `尚无真人盲测结论。${result.human?.trials ? `另有 ${result.human.trials} 题可用于盲测。` : ""}`}</p>
 <p>取色点、原画像素和配方回放通过 ${fraction(other.technical)} 个候选。开局查过 ${result.proof.early.toLocaleString("en-US")} 种配比，含长划。${result.full ? "另枚举 " + result.proof.total.toLocaleString("en-US") + " 种一至二十笔轻点配比。" : "回放每个候选的实际配方。"}保留的题要能在 7 到 20 笔内调到 99%。</p>
 <p>本次全图 ${usage.scene.calls} 次，局部复看 ${usage.zoom.calls} 次，角色复核 ${usage.role.calls} 次，估算 ${price(bill)}。本次开发含试跑与同图复测累计 ${usage.all.calls} 次，约 ${price(usage.all.usd)}。基于响应里的 token 用量，按每百万普通输入 $2、缓存读 $0.1、写 $2.5、输出 $10 估算，实际费用以账单为准。离线查看报告或回放不花 API 额度。</p></details>
 <section class="records" id="records"><h2>${combined ? (result.repeat ? "第二轮" : "第一轮") + " · 画作清单" : "逐画核对"}</h2><p class="aux">展开画名，点选衣物看轮廓。数字是穿着者编号，白圈为真实取色点。选择「全部人物」可核对人数。</p>
 <nav>${menu.map(([key, label]) => `<button data-view="${key}">${label}</button>`).join("")}<span id="found" aria-live="polite"></span></nav>
 ${rows.map((r) => pageRow(r, rowMap.get(r.id), combined ? Number(result.repeat) : null)).join("")}
 </section><p class="aux">丹青工坊 · ${esc(result.version)}　／　测试结果独立保存，未改动游戏题库。</p>
 `;
}

// Pair the same reference person in both runs. Model IDs may change
// between runs or may be absent entirely when a face is missed.
function roleDistribution(result, repeat, line) {
  const second = new Map(repeat.rows.map((r) => [r.id, r.roles.people]));
  const people = result.rows.flatMap((r) =>
    r.roles.people.map((p, index) => ({
      ...p,
      other: second.get(r.id)[index],
      garments: r.targets.filter((t) => t.person === index).length,
    })),
  );
  const groups = ["女子", "孩童", "男子"].map((kind) => {
    const members = people.filter((p) => p.kind === kind);
    return {
      kind,
      total: members.length,
      first: members.filter((p) => p.correct).length,
      second: members.filter((p) => p.other.correct).length,
      count: members.filter((p) => p.correct && p.other.correct).length,
      garments: members.reduce((sum, p) => sum + p.garments, 0),
    };
  });
  const unspecified = people.filter((p) => !p.kind).length;
  const breakdown = groups
    .map((g) => g.kind + " " + g.total + " 名")
    .join("、");
  const ownership = groups
    .map((g) => g.kind + " " + g.garments + " 件")
    .join("、");
  return `<details class="panel method" id="role-groups"><summary>这批画里有谁 · ${people.length} 人的角色分布</summary>
    <p>${breakdown}。另有 ${unspecified} 人角色未定，只核对位置。表中按参照角色分组，未识别的人仍计入分母。</p>
    <table><thead><tr><th>参照角色</th><th>第一轮</th><th>第二轮</th><th>两轮都对</th></tr></thead><tbody>${groups
      .filter((g) => g.total)
      .map((g) => line(g, g.kind))
      .join("")}</tbody></table>
    <p>按穿着者看指定衣物，${ownership}。本批以「妈妈的新衣」为主，成年男子样本不足，无法据此估计其他题材的人物识别率。</p>
  </details>`;
}

function subjectBreakdown(result, repeat, line) {
  const rows = result.rows.map((r, i) => {
    const steps = [subjectStep(r), subjectStep(repeat.rows[i])];
    return { id: r.id, title: r.title, steps, both: Math.min(...steps) };
  });
  const counts = ["认对主参照", "并取得合格色", "并排为首选"].map((label, i) =>
    line(
      {
        first: rows.filter((r) => r.steps[0] > i).length,
        second: rows.filter((r) => r.steps[1] > i).length,
        count: rows.filter((r) => r.both > i).length,
        total: rows.length,
      },
      label,
    ),
  );
  const details = stepDescription.slice(0, 3).map((label, step) => {
    const cases = rows.filter((r) => r.both === step);
    if (!cases.length) return "";
    return `<div class="ruleline">${label} · ${cases.length} 幅</div>
      <div class="cases">${cases.map((r) => `<button data-round="${r.steps.indexOf(step)}" data-id="pic-${r.id}">${r.id}　${esc(r.title)} ↗</button>`).join("")}</div>`;
  });
  return `<details class="panel method" id="subjects"><summary>认出了衣服，为什么没有选它出题</summary>
    <p>主参照指看原画时预先选定的衣物。同画可有多件，每轮至少有一件同时满足该行及之前的条件，才记一幅。这里单看主参照，其他人物或衣物出错仍会影响整幅成绩。</p>
    <table><thead><tr><th>核对项</th><th>第一轮</th><th>第二轮</th><th>两轮都对</th></tr></thead><tbody>${counts.join("")}</tbody></table>
    <p>合格色需要取色点在参照内、拥有可用配方并通过技术核对。没有选到主参照时，工坊仍可能推荐另一件衣物。下方按两次中最早没通过的步骤分组，每画只列一次，点画名可看对应轮次。</p>
    ${details.join("")}
    </details>`;
}

function stabilityHeader(stat, result, repeat) {
  const { all: a, development: d, holdout: h } = stat.groups;
  const badge = (m, label) =>
    `<div>${label}<strong>${percent(m)}</strong><small>${fraction(m)}</small></div>`;
  const line = (m, label) =>
    `<tr><td>${label}</td><td>${m.first} / ${m.total}</td><td>${m.second} / ${m.total}</td><td>${fraction(m)}<small>${percent(m)}</small></td></tr>`;
  const e = stat.evidence;
  const failures = stat.misses
    .map(
      (r) => `<div class="fault"><b>${r.id}　${esc(r.title)}</b>
    <div>${r.full.map((ok, i) => `<button class="visit" data-round="${i}" data-id="pic-${r.id}">第${i + 1}轮 · ${ok ? "通过" : "未过"} ↗</button>`).join("")}</div>
    <div class="aux">${esc([...new Set(r.issues.flat().filter((text) => !text.startsWith("首选")))].join("。"))}</div></div>`,
    )
    .join("");
  return `<header><div class="eyebrow">丹青工坊　0.8　／　妈妈的新衣　／　两轮都通过</div>
  <h1>人物与衣物验收<span>${stat.passed ? "达到标准" : "待复核"}</span></h1>
  <div class="totals">${badge(a.full, "整幅认对")}${badge(a.people, "人物角色")}${badge(a.dressed, "衣物与穿着者")}${badge(a.multi, "多人画整幅")}</div></header>
  <section class="panel split"><div><h2>同一幅画，连续两次都要认对</h2>
  <p class="aux">${a.full.total} 幅原画分别交给 ${esc(stat.model)} 识别两次。每幅只计一次，漏人、多报、认错角色，或任一指定衣物的穿着者、衣类、色系、位置或已标叠穿层次不对，整幅都算失败。</p>
  <table><thead><tr><th>核对项</th><th>第一轮</th><th>第二轮</th><th>两轮都对</th></tr></thead><tbody>
  ${line(a.full, "全部画作")}${line(d.full, "回归集")}${line(h.full, "原留出集")}${line(a.multi, "多人画")}${line(a.people, "明确角色")}${line(a.dressed, "指定衣物")}${line(a.layer, "叠穿层次")}
  </tbody></table>
  <p class="aux">两轮共用同一批原画与参照。第一轮后检查了失败原因并补充角色核验，第二轮用于复测。衣物位置按 20% 轮廓交并比核对，精细描边另评。尚无真人盲测结果。</p></div>
  <div class="notes"><h2>${stat.misses.length} 幅没能两次都过</h2>${failures || "无遗漏。"}
  <div class="ruleline">自动出题另算</div>
  <p class="aux">原先 ${a.primary.total} 幅正例中，${a.primary.count} 幅两轮首选都符合参照。扩展到全部画作，首选分别命中 ${a.preference.first} 和 ${a.preference.second} 幅，两轮一致命中 ${fraction(a.preference)}。仅作候选，未写入游戏。</p>
  </div></section>
  ${roleDistribution(result, repeat, line)}
  ${subjectBreakdown(result, repeat, line)}
  <details class="panel method"><summary>如果把衣物范围的标准再收紧</summary>
  <p>用预测与参照的重叠面积除以两者合计覆盖的面积，得到交并比。沿用原测试的 20% 定位标准，参照是人工观察标出的粗轮廓。把门槛提高后沿用相同配对，仍要认对所属人物、衣类和色系。</p>
  <table><thead><tr><th>交并比</th><th>第一轮</th><th>第二轮</th><th>两轮都对</th></tr></thead><tbody>${a.overlap.map((v) => line(v, "≥ " + Math.round(v.threshold * 100) + "%")).join("")}</tbody></table>
  <div class="ruleline">再看模型指出的布面位置</div>
  <p>模型还会在每件衣物内指定 1 至 5 个点。沿用 20% 定位和相同的认人、认衣条件，要求点同时落在预测和参照轮廓内。内部点由模型直接给出，和工坊最终选取的白圈分开检查。</p>
  <table><thead><tr><th>内部点</th><th>第一轮</th><th>第二轮</th><th>两轮都对</th></tr></thead><tbody>${line(e.firstPoint, "首个点")}${line(e.anyPoint, "至少一点")}</tbody></table>
  <p>对首选和备选色的白圈检查是否落进另一个人的预测衣物范围。两轮分别发现 ${e.runs.map((r) => r.conflicts.length + " / " + r.total).join(" 和 ")} 处重叠。此项只查模型自身是否矛盾，无法排除轮廓本身有误。</p>
  </details>
  <div id="turn"><h2>逐画核对</h2><div class="tabs"><button class="switch" aria-pressed="true" data-round="0">第一轮</button><button class="switch" aria-pressed="false" data-round="1">第二轮</button></div><a href="#records">直接看画 ↓</a></div>`;
}

export function reportPage(result, images, stat, repeat) {
  const combined = !!stat && !!repeat;
  const first = roundPanel(result, images, combined);
  // Only one copy of each JPEG. The inactive panel lives in a template so
  // radio groups, fragment links and IDs always point to the visible run.
  const second = combined
    ? roundPanel(
        repeat,
        images.map((s) => ({ id: s.id, image: "@copy-" + s.id })),
        true,
      ).replace(/src="@copy-([A-Z0-9]+)"/g, 'data-source="$1"')
    : "";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
 <title>丹青工坊 0.8 · 人物与衣物验收</title><style>${css + sceneCSS}</style></head>
 <body><main>${combined ? stabilityHeader(stat, result, repeat) : ""}<div id="current">${first}</div>${combined ? `<template id="other">${second}</template>` : ""}</main><script>${script}</script></body></html>`;
}
