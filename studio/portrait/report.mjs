const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const statuses = {
  ok: "符合参照",
  review: "需复核",
  held: "已暂缓",
  missing: "缺少响应",
  error: "技术异常",
};
const decisions = { pass: "通过", reject: "拦截", review: "需修改" };
const percent = (n, total) =>
  total ? Math.round((1000 * n) / total) / 10 + "%" : "待测";
const fraction = ({ count, total }) => count + " / " + total;
const tone = (p) => (p.garment.tone ?? "") + p.garment.label;
const price = (s) => (s.usd === null ? "待核算" : "$" + s.usd.toFixed(4));
const summaryMetric = (label, value, note) =>
  `<div><small>${esc(label)}</small><b>${esc(value)}</b><small>${esc(note)}</small></div>`;
const polyPath = (p, [w, h]) =>
  p
    .map(
      (poly) =>
        '<polygon points="' +
        poly.map(([x, y]) => (x * w) / 1000 + "," + (y * h) / 1000).join(" ") +
        '"/>',
    )
    .join("");
function drawing(r, src, p) {
  const [w, h] = r.size,
    whole = [0, 0, w, h];
  const focus = p ? p.focus : whole;
  const circle = p
    ? `<circle cx="${p.sample[0]}" cy="${p.sample[1]}" r="${Math.max(focus[2], focus[3]) / 40}" fill="none" stroke="#382312" stroke-width="4" vector-effect="non-scaling-stroke"/><circle cx="${p.sample[0]}" cy="${p.sample[1]}" r="${Math.max(focus[2], focus[3]) / 40}" fill="none" stroke="#fff" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`
    : "";
  const base = `<svg role="img" aria-label="${esc(r.title)}" viewBox="${focus.join(" ")}"><clipPath id="frame-${r.id}"><rect width="${w}" height="${h}"/></clipPath><g clip-path="url(#frame-${r.id})"><image width="${w}" height="${h}" href="${src}"/>`;
  return (
    base +
    `<g class="areas ref">${r.reference.targets.map((t) => polyPath(t.polygons, r.size)).join("")}</g><g class="areas ai">${p ? polyPath(p.garment.polygons, r.size) : ""}</g><g class="pin">${circle}</g></g></svg>`
  );
}
function card(r, s, diff) {
  const items = [...r.items].sort(
    (a, b) => Number(b.primary) - Number(a.primary),
  );
  const pick = items[0],
    status = statuses[r.status];
  const tags = r.reference.targets.map((t) => t.piece).join("、");
  const values = items
    .map(
      (
        p,
        index,
      ) => `<button class="color" data-index="${index}" aria-pressed="${index === 0}">
 <i style="background:${esc(p.color)}"></i><span>${p.primary ? "首选" : p.usable ? "备选" : "未入选"} · ${esc(tone(p))}<small>${esc(p.color)}　${p.recipe.length} 笔　${p.score}%</small></span></button>`,
    )
    .join("");
  return `<article data-group="${r.group}" data-status="${r.status}" data-id="${r.id}">
 <div class="topline"><small>${r.id}</small><strong>${esc(r.title)}</strong><em class="${r.status}">${status}</em></div>
 <div class="art">${drawing(r, s.image, pick)}</div>
 <div class="inner"><small>${tags ? "期望 · " + esc(tags) : "期望 · 保留疑点，暂缓自动入库"}</small>
 <p>${esc(r.reference.note)}</p><div class="colors">${values || "<small>没有产生可用颜色</small>"}</div>
 ${r.issues.length ? `<p class="warning">${r.issues.map(esc).join("<br>")}</p>` : ""}
 ${diff ? `<p class="prev">上版 · ${esc(diff.before.piece ?? "无首选")} ${esc(diff.before.primary ?? "")} · ${statuses[diff.before.status]}</p>` : ""}
 <details><summary>看检测依据与配方</summary>
 ${r.reference.person ? "参照人物 · " + esc(r.reference.person) + "<br>" : ""}${r.recovered ? "首次响应截断，放宽输出长度补测。<br>" : ""}分析底图 · ${r.size.join(" × ")}<br>
 ${r.regions.map((g) => esc((g.tone ?? "") + g.label) + (g.ious.length ? "　与参照重叠 " + g.ious.map((n) => percent(n, 1)).join(" / ") : "")).join("<br>")}
 ${items.map((p) => `<p>${esc(tone(p))} · 取色点 (${p.sample.join(", ")})<br>前六笔最高 ${p.earlyBest}% · 回放 ${p.score}%<br>${esc(p.recipe.join("、"))}</p>`).join("")}</details></div></article>`;
}
function controls(rows) {
  const cards = [...document.querySelectorAll("article")];
  const get = (id) => document.getElementById(id);
  function apply() {
    let count = 0;
    cards.forEach((card, i) => {
      const r = rows[i],
        label = get("group").value,
        mode = get("mode").value;
      card.hidden =
        (label !== "" && label !== card.dataset.group) ||
        (mode === "check" && ["ok", "held"].includes(r.status)) ||
        (mode === "ok" && r.status !== "ok") ||
        (mode === "changed" && !r.changed);
      if (!card.hidden) count++;
      const svg = card.querySelector("svg"),
        item = r.items[Number(card.dataset.item || 0)];
      const rect = get("crop").checked && item ? item.focus : [0, 0, ...r.size];
      svg.setAttribute("viewBox", rect.join(" "));
      ["x", "y", "width", "height"].forEach((a, i) =>
        svg.querySelector("rect").setAttribute(a, rect[i]),
      );
      svg
        .querySelector(".pin")
        .setAttribute("visibility", get("dot").checked ? "visible" : "hidden");
      svg
        .querySelector(".ref")
        .setAttribute("visibility", get("ref").checked ? "visible" : "hidden");
      const ai = svg.querySelector(".ai");
      ai.setAttribute("visibility", get("auto").checked ? "visible" : "hidden");
      if (item) {
        for (const c of svg.querySelectorAll("circle")) {
          c.setAttribute("cx", item.sample[0]);
          c.setAttribute("cy", item.sample[1]);
        }
        ai.replaceChildren();
        for (const points of item.polygons) {
          const polygon = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "polygon",
          );
          polygon.setAttribute(
            "points",
            points
              .map(([x, y]) =>
                [(x * r.size[0]) / 1000, (y * r.size[1]) / 1000].join(","),
              )
              .join(" "),
          );
          ai.appendChild(polygon);
        }
      }
    });
    get("number").textContent = count + " 幅";
    get("empty").hidden = count !== 0;
  }
  for (const input of document.querySelectorAll("select,input"))
    input.onchange = apply;
  for (const card of cards)
    for (const button of card.querySelectorAll("button.color"))
      button.onclick = () => {
        card.dataset.item = button.dataset.index;
        for (const other of card.querySelectorAll("button.color"))
          other.setAttribute("aria-pressed", String(other === button));
        apply();
      };
  apply();
}
export function reportPage(result, sources) {
  const {
    version,
    rows,
    metrics: m,
    proof,
    human,
    judge: j,
    usage,
    comparison,
  } = result;
  const diff = (id) => comparison?.changes.find((d) => d.before.id === id);
  const data = rows.map((r) => ({
    status: r.status,
    size: r.size,
    changed: !!diff(r.id),
    items: [...r.items]
      .sort((a, b) => Number(b.primary) - Number(a.primary))
      .map((p) => ({
        sample: p.sample,
        focus: p.focus,
        polygons: p.garment.polygons,
      })),
  }));
  const alternatives = rows.filter(
    (r) =>
      !r.hold &&
      r.items.some((p) => p.primary && p.target < 0) &&
      r.checks.some((c) => c.ready),
  );
  const names = {
    hit: "指认命中",
    fast: "三秒内命中",
    crop: "取景不差于全图",
    first: "首选获多数票",
    topTwo: "进入多数人的前二",
  };
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>丹青工坊 · 人物画验收</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4efe4;color:#193e37;font:15px/1.65 system-ui,"PingFang SC",sans-serif}main{max-width:1180px;margin:auto;padding:20px}header{background:#123d37;color:#fff4d8;border-radius:17px;padding:30px;outline:1px solid #ab9463;outline-offset:-7px}small{display:block;color:#73664e;font-size:13px}header small{color:#e7ca8f}h1,h2,.topline strong{font-family:"Songti SC","STSong",serif}h1{font-size:clamp(26px,4vw,39px);line-height:1.35;margin:5px 0 12px}h2{font-size:23px;margin:24px 0 9px}p{margin:7px 0 12px}a{color:inherit}header a{margin-right:16px;text-underline-offset:5px}header .stamp{float:right;writing-mode:vertical-rl;letter-spacing:4px;padding:9px 5px 5px;border:3px double #ffead0;background:#b33a29;transform:rotate(5deg);border-radius:4px;font-family:serif}.stats,section{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:14px 0}.stats div,article,.sheet,main>details{background:#fffcf6;border:1px solid #e0d4bd;border-radius:12px;min-width:0}.stats div,.sheet,main>details{padding:15px 19px}.stats b{font:600 29px/1.55 Georgia;display:block}.grid2{display:grid;grid-template-columns:1.1fr 1fr;gap:14px}.sheet h2{margin:0 0 12px;font-size:21px}.line{display:flex;align-items:center;justify-content:space-between;gap:9px;padding:7px 0;border-bottom:1px solid #ede5d7;font-size:14px}.line span:last-child{text-align:right}.line+small{margin-top:9px}.warning,.review,.missing,.error,.fail{color:#a53927}.warning{font-size:14px;border-left:2px solid #ca775a;padding-left:9px}.prev{font-size:13px;color:#666}summary{cursor:pointer;font-weight:600}small+summary{margin-top:10px}details[open] summary{margin-bottom:10px}details{font-size:14px;overflow-wrap:anywhere}main>details{margin-top:12px}.bar{position:sticky;top:0;z-index:3;display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;padding:11px 0;background:#f4efe4f7;border-bottom:1px solid #d6c6a9;font-size:14px}select,button{font:inherit;color:inherit;background:#fffcf6;border:1px solid #d2c2a3;border-radius:8px;cursor:pointer}select{padding:8px}input{accent-color:#196453}label{cursor:pointer}.reftext{color:#09756c}.aitext{color:#ab422a}section{grid-template-columns:repeat(auto-fit,minmax(min(100%,327px),1fr));align-items:start}article{overflow:hidden}.topline{display:flex;align-items:center;justify-content:space-between;gap:9px;padding:13px 15px}.topline strong{font-size:19px;flex:1;line-height:1.4}em{font-size:12px;padding:3px 7px;background:#f8e9de;font-style:normal;border-radius:5px}.ok,.held{background:#e2eee7;color:#235f4e}.art{background:#ede5d4;padding:12px}svg{display:block;width:100%;height:280px;overflow:hidden}.areas polygon{stroke-width:1.6;vector-effect:non-scaling-stroke}.areas:not([visibility]){visibility:hidden}.ref polygon{stroke:#32e7d4;fill:#0a827447}.ai polygon{stroke:#ff7848;fill:#ed64352e}.inner{padding:14px 16px}.colors{display:grid;gap:5px;margin:10px 0}.color{display:flex;align-items:center;gap:12px;padding:6px 11px;text-align:left;background:transparent;border-color:transparent}.color[aria-pressed=true]{border:1px solid #b39a69;background:#f7f0e2}.color i{width:53px;height:40px;border-radius:6px;box-shadow:inset 0 0 0 1px #0001}.color small{font-size:12px}.color span{font-weight:550}.color small{font-weight:400}article details{border-top:1px solid #e7dece;padding-top:10px}footer{margin-top:19px}
@media(max-width:780px){main{padding:12px}.stats{grid-template-columns:1fr 1fr;gap:7px}.stats div{padding:11px}.stats b{font-size:25px}.grid2{grid-template-columns:1fr}.sheet,main>details{padding:13px}header{padding:21px 19px}.bar{gap:7px 10px;font-size:13px}.line{font-size:13px}select{padding:6px}.stamp{font-size:12px}h1{font-size:24px}.bar label{white-space:nowrap}svg{height:250px}}
</style>
<main><header><span class="stamp">丹青工坊</span><small>画个中国年　／　妈妈的新衣</small><h1>人物画选题验收</h1>
<p>${rows.length} 幅回归样本　·　${m.found.total} 件参照衣物　·　${j.total} 道独立验题</p>
<nav><a href="#cases">逐画看结果</a><a href="#judge">验题记录</a><a href="#human">手机盲测</a></nav></header>
<div class="stats">
${summaryMetric("首选命中参照", fraction(m.primary), "暂缓组另计")}
${summaryMetric("可用参照衣物", fraction(m.ready), "含同画备选")}
${summaryMetric("技术校验", fraction(m.hard), "含未入选的候选")}
${summaryMetric("严重错题拦截", j.serious.rate === null ? "待测" : j.serious.hits + " / " + j.serious.total, "独立验题 · " + j.answered + " 道已答")}
</div>
<div class="sheet"><b>${result.blockers.length ? "本轮尚未通过整体验收" : "本轮回归达标"}</b>　${rows.filter((r) => r.status === "ok").length} 幅符合正例参照，${rows.filter((r) => r.status === "review").length} 幅需复核，${rows.filter((r) => r.status === "held").length} 幅按预期暂缓。<p>${alternatives.length ? "以下画作找到了目标衣物，但排在备选里。" + alternatives.map((r) => "《" + esc(r.title) + "》").join("、") : ""}</p><small>首选按每幅正例计，衣物按件计。《麻姑献寿》一幅画有围裙和长裙两件参照。技术校验逐个检查全部候选色，不能证明选中了正确衣物。</small></div>
<div class="grid2" style="margin-top:14px"><div class="sheet"><h2>工坊回放</h2>
${Object.entries(m)
  .map(
    ([k, a]) =>
      `<div class="line"><span>${a.label}<small>${a.target === null ? "仅观察" : "目标 ≥ " + a.target + "%"}${comparison ? "　基线 " + fraction(comparison.metrics[k]) : ""}</small></span><span class="${a.passed === false ? "fail" : ""}">${fraction(a)}　${percent(a.count, a.total)}</span></div>`,
  )
  .join("")}
<small>首次截断的响应可单独补测，初次结果保留。参照区按原图目测标注，交并比达到 20% 只说明大致位置相合。现版未输出独立人物编号，人物归属准确率待测。近景只检查是否收紧取景并保留头部线索。</small>
</div><div class="sheet" id="judge"><h2>独立验题 · ${j.status === "pass" ? "通过" : j.answered === j.total ? "未通过" : "待补测"}</h2>
<p>每次只给模型看一道题及带圈和不带圈的两张图。答案留在本地。</p>
<div class="line">严重错误检出　≥ 95%<span>${j.serious.rate === null ? "待测" : j.serious.hits + " / " + j.serious.total}</span></div>
<div class="line">正常题误拦　≤ 10%<span>${j.normal.rate === null ? "待测" : j.normal.falseRejects + " / " + j.normal.total}</span></div>
<div class="line">需修改的题被识别<span>${j.answered === j.total ? j.review.hits + " / " + j.review.total : "待测"}</span></div>
${j.cases
  .filter((c) => c.actual && c.actual !== c.decision)
  .map(
    (c) =>
      `<p class="warning">《${esc(c.title)}》${esc(c.prompt)}<br>${esc(c.reason)} 模型判为${decisions[c.actual]}。</p>`,
  )
  .join("")}
<details><summary>展开全部验题记录</summary>${j.cases.map((c) => `<p><b>${esc(c.title)}</b> · ${esc(c.prompt)}<br>期望${decisions[c.decision]}　模型${decisions[c.actual] ?? "未答"}<small>${esc(c.reason)}</small></p>`).join("")}</details>
<h2 id="human" style="margin-top:23px">手机盲测 · ${human.status === "pending" ? "待测" : human.status === "pass" ? "通过" : "未通过"}</h2><p>${human.trials} 题，已收到 ${human.ballots} 份有效答卷。至少需要 ${human.minBallots} 位不同参与者。只有取景变化的题参与构图比较。</p>
${Object.entries(human.metrics)
  .map(
    ([k, a]) =>
      `<div class="line">${names[k]}　≥ ${a.target}%<span>${a.passed === null ? "待测" : fraction(a) + "　" + a.percent + "%"}</span></div>`,
  )
  .join("")}
<small>只纳入能与参照对应的可用色。指认与构图按票，选色按每题过半票统计。盲测题不代表整批选题的通过率。</small></div></div>
<details><summary>版本、复测差异与费用</summary>
<p>${esc(version)}　·　${esc(result.model)}　·　本轮离线回放调用 0 次</p>
<p>${comparison ? "对照基线有 " + comparison.changes.length + " 幅变化，退步 " + comparison.regressions.length + " 项，改善 " + comparison.improvements.length + " 项。" : "首次记录，暂无上一版。"}${esc(comparison?.regressions.join("、") ?? "")}</p>
<p>识别记录 ${usage.detect.calls} 条，合计估算 ${price(usage.detect)}。独立验题 ${usage.judge.calls} 条，合计估算 ${price(usage.judge)}。含历史缓存，不能当作本次新增账单。估算单价按每百万 token 的普通输入 $2、缓存读取 $0.1、缓存写入 $2.5、输出 $10。</p>
<p>完整枚举了前六笔的 ${proof.early.toLocaleString("zh-CN")} 种配比，检查能否提前达到 99%。7 至 20 笔以真实游戏回放达标为准。面积判断用独立粗略轮廓，仍需单独验证真实布料边缘。</p>
<p>待处理项目　${esc(result.blockers.join("、") || "无")}</p></details>
<h2 id="cases">逐画回放</h2><p>选一块色卡查看对应白圈。勾选两种轮廓可对照人物衣物的位置。暂缓组允许提出候选，直接给出首选时标记复核。</p>
<div class="bar"><select id="group" aria-label="按难点筛选"><option value="">全部难点</option>${result.groups.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join("")}</select>
<select id="mode" aria-label="按结果筛选"><option value="">全部结果</option><option value="check">需复核或异常</option><option value="ok">符合参照</option><option value="changed">与基线不同</option></select>
<label><input id="dot" type="checkbox" checked>白圈</label><label class="reftext"><input id="ref" type="checkbox">参照区</label><label class="aitext"><input id="auto" type="checkbox">模型轮廓</label><label><input id="crop" type="checkbox">题面取景</label><b id="number"></b></div>
<p id="empty" hidden>当前筛选没有匹配画作。</p><section>${rows.map((r, i) => card(r, sources[i], diff(r.id))).join("")}</section>
<footer><small>丹青工坊 · 仅作选题回归。暂缓组是编辑判断，未参与开发的新画另行验收。</small></footer></main>
<script>(${controls})(${JSON.stringify(data).replaceAll("<", "\\u003c")})</script></html>`;
}
