// Static report. Text from model responses and art metadata is escaped
// before display, images are embedded JPEG previews. No requests.
{
  const {
    cards,
    base,
    stats,
    series,
    overall,
    cost,
    preference,
    fresh,
    detail,
    secondary,
    panels,
  } = data;
  const $ = (id) => document.getElementById(id);
  const esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  const names = ["原图一", "原图二", "原图三", "压缩图", "新回答"];
  const fraction = (a, b) => a + " / " + b;
  const pct = (a, b) => Math.round((a * 1000) / b) / 10 + "%";
  const sumFn = (xs, f) => xs.reduce((x, r) => x + f(r), 0);
  const first4 = stats.slice(0, 4);
  const beforeAll = sumFn(first4, (r) => r.before),
    nowAll = sumFn(first4, (r) => r.representative);
  const readyCorrect = data.readyRight;
  const reviewFirst4 = (c) => c.versions.slice(0, 4);
  const cases = [
    ["gain", "新增", (c) => c.new],
    ["miss", "有分歧", (c) => !c.stable],
    ["held", "曾暂缓", (c) => reviewFirst4(c).some((v) => v.after && !v.ready)],
    ["all", "全部", () => true],
  ];
  const score = (title, big, explain) =>
    `<div>${title}<b>${big}</b><small>${explain}</small></div>`;
  $("top").innerHTML =
    `<div><div class="line"><i>丹</i>丹青工坊　1.1　/　妈妈的新衣<a href="#evidence">看验收明细 ↓</a></div>
  <h1>古画里，选哪件衣服？</h1>
  <p>同一批 ${cards.length} 幅画，三轮原图，一轮压缩图。衣褶与阴影算进衣物面积，取色点尽量避开绣线和边饰。</p></div>`;
  const comparisonSum = series.reduce((s, t) => s + t.spacing.before[1], 0);
  const totalAdjacent = series.reduce((s, t) => s + t.spacing.after[1], 0);
  const aggregate = (n, s, b) =>
    `<tr><td>${names[n]}</td><td>${s.before}</td><td>${s.representative}</td><td>${s.readyPass} / ${s.ready}</td><td>${b.rates.accepted} / ${b.rates.all}</td></tr>`;
  const auxiliary = data.supplemental.filter((t) => t.kind === "gallery");
  const noPeople = data.supplemental.filter((t) => t.kind === "control");
  const statTable = first4.map((s, k) => aggregate(k, s, series[k])).join("");
  const money = (n) => "$" + n.toFixed(2);
  const { stability: st, reuse } = data;
  function ringAt(sample, view, cls) {
    const scale = Math.min(
      data.phoneBox.width / view[2],
      data.phoneBox.height / view[3],
    );
    return [
      ["#1b1512", 0.72, 4.2],
      ["#fff", 1, 2.4],
    ]
      .map(
        ([stroke, opacity, line]) =>
          `<circle class="${cls}" cx="${sample[0] + 0.5}" cy="${sample[1] + 0.5}" r="${7 / scale}" fill="none" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="${line / scale}"/>`,
      )
      .join("");
  }
  function paired(group) {
    const { title, versions, original } = cards.find((c) => c.id === group.id);
    const [W, H] = versions[2].size;
    const cells = group.parts
      .map((p) => {
        const { focus } = p.frame;
        return `<div ${p.primary ? "data-original" : "data-alt"} class="garment">
        <div class="multi-photo">
          <svg width="${focus[2]}" height="${focus[3]}" viewBox="${focus.join(" ")}" role="img" aria-label="${esc(title + " " + p.label)}">
           <image href="${original}" width="${W}" height="${H}" preserveAspectRatio="none"/>
           ${ringAt(p.sample, focus, "pin")}
          </svg>
        </div>
        <div class="strip" style="background:${p.color}"></div>
        <span class="rank">${p.primary ? "原题" : "备选"} · ${p.recipe.length} 笔</span>
        <b>${esc(p.label)}</b>
        <span>${p.color}</span>
        <span>题图约 ${p.frame.areaPercent}%</span>
      </div>`;
      })
      .join("");
    const example = group.compare
      ? `<p class="why">同看原图第一轮，${group.compare.map((p) => esc(p.label) + "约占全画 " + p.fullPercent + "%").join("，")}。各自取景后，分别约占题图 ${group.compare.map((p) => p.area + "%").join(" 和 ")}。两件都够显眼。</p>`
      : "";
    return `<div class="multi" data-source="${group.id}"><div class="title"><h3>${esc(title)}</h3><span class="badge">${group.parts.length - 1} 道备选</span></div>
      <div class="which">${cells}</div>${example}</div>`;
  }
  const mistakes = cards.flatMap((c) =>
    c.versions
      .filter((r) => r.detail?.pass && !r.detail.ok)
      .map(
        (r) =>
          `<button data-jump="${c.id}" data-version="${r.n}">${esc(c.title)} · ${names[r.n - 1]} ↗</button>`,
      ),
  );
  const examples = cards.flatMap((c) => {
    const r = reviewFirst4(c).find((v) => v.panels?.pass);
    return r
      ? [
          `<button data-jump="${esc(c.id)}" data-version="${r.n}">${esc(c.title)} · ${names[r.n - 1]} ↗</button>`,
        ]
      : [];
  });
  document.querySelector("main").innerHTML = `
  <section class="summary" aria-label="主要结果">
   ${score("四轮稳定通过", data.stable.length + " / " + cards.length, "原有 " + base.allIntersection + " 幅，新增 " + data.added.length + " 幅")}
   ${score("主衣物与底色", pct(nowAll, overall.all), beforeAll + " → " + nowAll + " 次，共 " + overall.all + " 次")}
   ${score("自动推荐", data.readyTotal + " 次", readyCorrect + " 次符合预标要求")}
   ${score("本轮 API 估算", money(cost.estimate), cost.requests + " 次请求，含盲审")}
  </section>
  <div class="section" id="gallery"><h2>两版取色对照</h2><span class="sub">白圈标出取色点，展开详情看原图像素</span><a href="#seconds">同画备选 ${secondary.accepted} ↓</a></div>
  <div class="controls" role="group" aria-label="筛选画作">${cases.map(([k, name, fn]) => `<button data-group="${k}" aria-pressed="${k === "gain"}">${name} ${cards.filter(fn).length}</button>`).join("")}
    <div class="opts"><label><input id="full" type="checkbox">看全画</label><label><input id="edge" type="checkbox">衣物轮廓</label><label><input id="clean" type="checkbox">隐藏白圈</label></div>
  </div>
  <div id="cards"></div>
  <section id="seconds">
   <div class="section"><h2>同一幅画，还能出哪几题？</h2><a href="#gallery">返回选题 ↑</a></div>
   <p class="note">${secondary.paired} 幅画提前标过同一女子的多件衣物。${secondary.considered} 种搭配里，有 ${secondary.accepted} 组四轮都能认准两件衣服、取到底色，颜色也分得开。补做的独立题面盲审通过 ${fraction(secondary.votes, secondary.observed)} 次。</p>
   <p class="note">下图统一用原图第三轮。${secondary.groups.length} 幅已入选的画可再出 ${secondary.accepted} 道备选，单独收录，不计入新增画作或主测试。</p>
   <div class="multiples">${secondary.groups.map(paired).join("")}</div>
   <p class="note">用现有 ${st.published} 题、${data.added.length} 幅新画和 ${secondary.accepted} 道同画备选，离线试排 ${secondary.attempts.toLocaleString("zh-CN")} 局。${secondary.size} 题中有 ${secondary.starts} 题当过第一题，${secondary.bad} 局出现同画、相近颜色或相似配方相邻。</p>
  </section>
  <div class="section" id="evidence"><h2>如何验收</h2><a href="#gallery">返回选题 ↑</a></div>
  <p class="note">每幅每轮只算一道首选，空缺记失败。自动推荐另作筛选，${nowAll - readyCorrect} 次符合预标的题也被暂缓。测试使用相同画作，不能据此推断新画的成功率。</p>
  <section class="readout"><h3>同一幅画，换一次识别还能选准吗？</h3>
   <table><thead><tr><th>每轮<br>45 幅</th><th>1.0<br>通过</th><th>1.1<br>通过</th><th>符合预标<br> / 推荐</th><th>题面盲审<br> / 总数</th></tr></thead>
   <tbody>${statTable}</tbody>
   <tfoot><tr><td>合计</td><td>${beforeAll}</td><td>${nowAll}</td><td>${fraction(readyCorrect, data.readyTotal)}</td><td>${fraction(overall.accepted, overall.all)}</td></tr></tfoot></table>
   <p><b>主衣物与底色。</b>用提前标好的 ${base.garments} 件衣物核对人物、衣名、色系、轮廓重合和圈心位置。再检查预标衣料和取色点附近的像素，分别至少有 13% 和 40% 接近样色。程序选题时读不到这些标注。</p>
   <p>原图三轮都通过的画从 ${base.originalIntersection} 增至 ${data.original.length} 幅。再加最长边 720 像素的压缩图，${data.all.length} 幅四轮都通过，旧版稳定的画丢失 ${data.lost.length} 幅。再要求每轮题面盲审都通过，剩 ${data.stable.length} 幅。</p>
   <p><b>题面盲审。</b>同一视觉模型在独立请求里看到干净题面、白圈、色条和题干，不知道版本、画名和预标。要同时认同圈心位置与衣料底色。改动的 ${overall.changed} 次里，新方案通过 ${overall.changedPass} 次，旧方案重审通过 ${overall.previousPass} 次。这是一项模型检查，仍需和真实玩家反馈区分。</p>
   <p><b>规则固定后重新识别。</b>按像素摘要选出原测试集中的 ${fresh.total} 幅再调用一次。旧版通过 ${fresh.before} 幅，新版通过 ${fresh.representative} 幅。推荐 ${fresh.ready} 幅，其中 ${fresh.readyPass} 幅符合预标。题面盲审通过 ${fraction(series[4].rates.accepted, fresh.total)}。这轮未参与调参。</p>
   <details><summary>看单人、双人和多人画的表现</summary>
    <table><thead><tr><th>画中人数</th><th>画作</th><th>四轮次数</th><th>预标通过</th><th>自动推荐</th></tr></thead>
    <tbody>${panels.groups.map((g, i) => `<tr><td>${["单人", "双人", "三人以上"][i]}</td><td>${g.works}</td><td>${g.all}</td><td>${g.correct}</td><td>${g.ready}</td></tr>`).join("")}</tbody></table>
    <p>按事先标注的人数分组。单人画也会遇到角色判断或叠穿问题。多人画里，几位女子姿势相近时，题干更难指准。</p>
   </details>
  </section>
  <section class="readout">
   <h3>同一幅画，重新识别会换颜色吗？</h3>
   <p>四轮预标和题面盲审均通过的 ${data.stable.length} 幅中，${st.same} 幅始终指向同一件衣物。把每幅画的四次取色两两对比，用游戏的契合度衡量，六对颜色都达到 99% 的只有 ${st.close} 幅。自动筛选更严，整批 ${cards.length} 幅里有 ${st.alwaysReady} 幅每轮都获推荐。</p>
   <div class="jumps">例外是《麻姑献寿》<button data-jump="L04" data-version="4">看红裙和绿围裙 ↗</button></div>
   <p>把现有 ${st.published} 题的参考配方照着涂，四轮各有 ${st.retained.join("、")} 题仍能达到 99%。原图第三轮复现了现有题库的全部取色点、颜色、取景和配方。发布后保留定稿，避免换一轮识别就改变答案。</p>
   ${reuse ? `<p><b>重开工坊后导入同一批文件。</b>本机沿用 ${reuse.pictures} 幅识别结果，多发 ${reuse.requests} 次请求。重新取景、取色、验证配方并导出后，压缩包内的 ${reuse.entries} 个文件与首次内容一致。改过尺寸或重新保存的图片按新图分析。该检查独立于四轮测试。</p>` : ""}
  </section>
  <section class="readout">
   <h3>颜色选对了，全画里好认吗？</h3>
   <p>对包含新回答在内的 ${preference.total} 次变化，交换新旧位置各判断一次，两次都选同一版才计偏好。新版 ${preference.now} 次，旧版 ${preference.prior} 次，相当 ${preference.tie} 次，意见不一致 ${preference.split} 次，均不合适 ${preference.neither} 次。偏好检验不替代预标。</p>
   <p>《孝仪纯皇后朝服像》的金色、蓝色分属不同衣层。预标选了金袍，但全画比较连续三轮更偏向蓝色。已保留蓝外罩作备选，未把这幅画列入新增候选。</p>
   <p>每幅新增候选都列出与当前 35 题中的最近色。近色仍可出题。取色和配方都保留，排题时隔开它们。没有改动线上题库。</p>
   <p><b>把四道候选混进题库试排。</b>四道新题两两组合，6 对中有 ${data.shuffle.together} 对最好隔开。合并后的 ${data.shuffle.size} 题有 ${data.shuffle.adjacent} 对颜色或配方相近。用实际游戏逻辑离线模拟 ${data.shuffle.attempts.toLocaleString("zh-CN")} 局空白存档，有 ${data.shuffle.starts} 道题当过第一题，${data.shuffle.bad} 局出现相邻冲突。候选包附可相邻和建议错开的画目。</p>
  </section>
  <section class="readout" id="detail">
   <h3>把衣料放大四倍，能救回暂缓题吗？</h3>
   <p>直接重跑的参考是三轮原图依次配对，第一轮对第二轮，第二轮对第三轮，第三轮对第一轮。已有首选却暂缓的 ${data.retried.count} 次里，下一轮仅 ${data.retried.ready} 次转为推荐。</p>
   <p>另做一次独立实验。所有有首选的暂缓项都送去复看全画、题面、放大局部和色条，要求人物、衣物、显眼程度和底色同时过关。只有预标和题面盲审均通过的题才应找回。</p>
   <table><thead><tr><th>批次</th><th>暂缓</th><th>应找回</th><th>找回</th><th>误收</th></tr></thead>
   <tbody>${[detail.main, detail.extra].map((s, i) => `<tr><td>${i ? "新回答" : "主四轮"}</td><td>${s.count}</td><td>${s.possible}</td><td>${s.recovered}</td><td>${s.misses}</td></tr>`).join("")}</tbody></table>
   <p>事先要求主四轮至少找回四成，两组都不误收。实验${detail.eligible ? "达到标准，仍需换一批新画验证" : "未达到标准"}。工坊没有用它自动放行，原成绩和推荐包均保持不变。</p>
   ${mistakes.length ? `<div class="jumps">查看误收项 ${mistakes.join("")}</div>` : ""}
  </section>
  <section class="readout" id="panels">
    <h3>绣纹太密，能在衣服别处找到底色吗？</h3>
    <p>主四轮有 ${panels.main.dense} 次因密纹被暂缓，其中 ${panels.main.possible} 次其实通过了预标和题面盲审。为此追加一次离线检查。在同一件衣服上，除了白圈周围，再找两处相隔较远的布料。如果三处都有足够的同色像素，就多了一条判断底色的依据。</p>
    <table><thead><tr><th>批次</th><th>密纹</th><th>应找回</th><th>找回</th><th>误收</th></tr></thead>
    <tbody>${[panels.main, panels.fresh].map((s, i) => `<tr><td>${i ? "新回答" : "主四轮"}</td><td>${s.dense}</td><td>${s.possible}</td><td>${s.found}</td><td>${s.mistakes}</td></tr>`).join("")}</tbody></table>
    <p>主四轮找回的记录来自 ${panels.main.sources} 幅画。${panels.worthFollowing ? "结果值得在新画上继续试。" : "结果未达到继续试用的标准。"}这项检查不花 API 费用，未改动原色、题图或推荐包。</p>
    <div class="jumps">展开后看两处金圈 ${examples.join("")}</div>
  </section>
  <section class="readout">
    <h3>真图、配方和批量导出</h3>
    <p>额外检查 ${auxiliary.length} 幅多人画、${noPeople.length} 幅不应出题的画。前者有 ${auxiliary.filter((t) => t.prompt).length} 幅首选，后者有 ${noPeople.filter((t) => t.prompt).length} 幅首选。两组均未计入主测试的 45 幅。</p>
    <p>主测试和附加样本验证了 ${data.steps.colors} 种原画色。检验 ${data.steps.early.toLocaleString("zh-CN")} 种前六笔可达组合，包含长划。每个导出目标都有 7 至 20 笔内调到 99% 的解，前六笔达不到 99%。</p>
    <p>用工坊导入、导出再解包，核对 ${sumFn(series, (t) => t.png)} 个候选的原始像素、题框、配方和坐标。按工坊顺序连续出题，五个推荐包中相邻近色或高度相似的配方合计从 ${comparisonSum} 对降至 ${totalAdjacent} 对。完整题单和推荐包均保留每幅画原先选中的颜色。</p>
    <details><summary>看批次和附加画作</summary>
      <table><thead><tr><th>批次</th><th>题图</th><th>推荐</th><th>相邻冲突<br>完整题单</th><th>相邻冲突<br>推荐包</th></tr></thead>
      <tbody>${series.map(({ png, spacing: s }, i) => `<tr><td>${names[i]}</td><td>${png}</td><td>${s.ready}</td><td>${s.before[0]} → ${s.after[0]}</td><td>${s.before[1]} → ${s.after[1]}</td></tr>`).join("")}</tbody></table>
      <p>压缩图这栏包含额外十幅。冲突沿用项目标准，OKLab 距离低于 0.14，或参考配方的颜料占比重合超过 60%。</p>
      ${data.supplemental.map((t) => `<p>《${esc(t.title)}》　${esc(t.prompt || "未出题")}${t.prompt ? " · " + (t.pass ? "题面通过" : "题面未通过") : ""}</p>`).join("")}
    </details>
  </section>
  <section class="readout">
    <h3>费用与范围</h3>
    <p>${esc(data.model)} 共 ${cost.requests} 次请求，${cost.ok} 次有效。按项目记录的用量和美元单价估算，本轮 ${money(cost.estimate)}，含局部实验 ${detail.requests} 次约 ${money(detail.usd)}、同画备选盲审 ${secondary.observed} 次约 ${money(secondary.usd)}。上轮 ${money(cost.previous)}，合计 ${money(cost.total)}。以平台账单为准。日常选色和排序在本地计算，无需这些验收请求。</p>
    <p>结论只涉及人物、衣物与原画颜色。未查证年代、作者或授权。预览图经过压缩，详情里的局部和色条取自分析底图。轮廓显示 AI 估计的衣物范围。题包里的 PNG 不带标记。</p>
  </section>
  <p class="end sub"><span>丹青工坊 1.1　/　人物画选题实验 · 全部图片已内嵌，可离线查看。</span><a href="#top">回到顶部 ↑</a></p>`;
  function painting(card, r, p, ok, label) {
    const [W, H] = r.size,
      full = $("full").checked;
    const caption = `<div class="caption"><b>${label}</b><span class="${ok ? "" : "tip"}">${ok ? "预标通过" : !p ? "未出题" : "预标未过"}</span></div>`;
    const view = full || !p ? [0, 0, W, H] : p.focus;
    const photo = r.n === 4 ? card.small : card.original;
    const [x, y, w, h] = p?.focus ?? view;
    const ring = p ? ringAt(p.sample, view, "marker") : "";
    const probes =
      p && p === r.after && r.panels?.pass
        ? r.panels.panels
            .map(
              ({ point: [u, v] }) =>
                `<circle class="probe" cx="${u + 0.5}" cy="${v + 0.5}" r="${r.panels.radius}"/>`,
            )
            .join("")
        : "";
    const line =
      full && p && (w < W || h < H)
        ? `<rect class="outline" x="${x}" y="${y}" width="${w}" height="${h}"/>`
        : "";
    const shape = p
      ? p.polygons
          .map(
            (poly) =>
              `<polygon vector-effect="non-scaling-stroke" points="${poly.map(([a, b]) => (a * W) / 1000 + "," + (b * H) / 1000).join(" ")}"/>`,
          )
          .join("")
      : "";
    const art = `<div class="art"><svg role="img" aria-label="${esc(card.title + " " + (p?.prompt ?? "全图"))}" width="${view[2]}" height="${view[3]}" viewBox="${view.join(" ")}"><image href="${photo}" width="${W}" height="${H}" preserveAspectRatio="none"/>${line}<g class="contour">${shape}</g>${probes}${ring}</svg></div>`;
    if (!p)
      return `<div class="paint">${caption}${art}<p class="fact">没有可用首选</p></div>`;
    return `<div class="paint">${caption}${art}
      <div class="key"><div class="dot" style="background:${p.color}"></div>
        <div><b>${esc(p.prompt.split("身上的").at(-1))}</b>${p.color} · ${p.recipe.length} 笔</div>
      </div>
      <p class="fact">${esc(p.prompt)}</p>
      <p>衣物约占${full ? "全画" : "题图"} ${full ? ((p.areaPercent * w * h) / (W * H)).toFixed(2) : p.areaPercent}%</p>
    </div>`;
  }
  const picked = new Map();
  function pixel(p, label) {
    if (!p) return "<div></div>";
    return `<div><div class="pixel"><img src="${data.patches[p.patch]}" width="73" height="73" data-tone="${p.color}" alt="${label} 版取色点周围的衣料"/><i class="marker"></i></div><b style="border-color:${p.color}">${label} · ${p.color}</b></div>`;
  }
  let active = cases[0][0];
  const baseRound = (c) => {
    const rounds = reviewFirst4(c);
    return (
      (active === "held" ? rounds.find((r) => r.after && !r.ready) : null) ??
      rounds.find((r) => r.ok && !r.was) ??
      rounds.find((r) => r.after && (!r.ok || !r.passed)) ??
      rounds.find((r) => !r.ok) ??
      rounds.find((r) => r.changed) ??
      rounds[2]
    );
  };
  function render(c) {
    const r = c.versions.find((x) => x.n === picked.get(c.id)) ?? baseRound(c);
    const nearest =
      c.new && c.closest
        ? `<p>第三轮候选和《${esc(c.closest.title)}》的 ${esc(c.closest.color)} 最接近。参考配方重合约 ${Math.round(c.closest.overlap * 100)}%，出题时建议隔开。</p>`
        : "";
    const note =
      c.note ??
      (r.ready
        ? "主衣物与取色点都清楚，保留这件衣服。"
        : r.after
          ? "保留候选及其题面，风险项可在下方查看。"
          : "本轮保留原画，未放入推荐包。");
    const warning = r.after?.warnings.join("，");
    const verdict = r.after ? (r.ready ? "推荐" : "暂缓") : "未出题";
    const choice = r.choice
      ? `<p>全画换位比较　${["1.0", "1.1"].includes(r.choice) ? "两次都偏好 " + r.choice : esc(r.choice)}</p>`
      : "";
    const controls = c.versions
      .map(
        (v) =>
          `<button data-round="${v.n}" aria-pressed="${r.n === v.n}" title="${v.after?.color ?? "未出题"}">${names[v.n - 1]}<i style="background:${v.after?.color ?? "transparent"}"></i></button>`,
      )
      .join("");
    const headline = c.new
      ? "新增候选"
      : c.stable
        ? "四轮通过"
        : "有分歧或漏选";
    return `<div class="title"><h3>${esc(c.title)}</h3><span class="badge${c.stable ? "" : " caution"}">${headline}</span></div>
      <div class="tabs" role="group" aria-label="选择识别轮次">${controls}</div>
      <div class="pair">${painting(c, r, r.before, r.was, "1.0")}${painting(c, r, r.after, r.ok, "1.1")}</div>
      <div class="why"><b>本轮${verdict}　</b>${esc(warning || r.after?.basis || (!r.after ? "未产生有效题目" : r.changed ? "同一件衣服换到更清楚的取色点" : "保留原取色"))}
        <p>${esc(note)}</p>
      </div>
      <details><summary>放大取色点，查看盲审和配方</summary>
        ${r.after ? `<div class="pair samples">${pixel(r.before, "1.0")}${pixel(r.after, "1.1")}</div><p>两张局部都以取色点为中心，保留分析底图的原始像素。</p>` : ""}
        <p>1.0　${esc(r.oldMark)}　·　1.1　${esc(r.newMark)}</p>
        <p>1.1 题面盲审　${!r.after ? "无首选，按未通过计" : (r.passed ? "通过" : "未过") + "。" + esc(r.reason)}</p>
        ${r.oldReason ? `<p>1.0 题面重审　${esc(r.oldReason)}</p>` : ""}
        ${r.detail ? `<p class="detail-note">局部实验　${r.detail.pass ? (r.detail.ok ? "找回" : "误收") : r.detail.ok ? "仍漏选" : "仍暂缓"}。${esc(r.detail.reason)}</p>` : ""}
        ${r.panels?.patterned ? `<p class="probe-note">密纹检查　${esc(r.panels.why)}。${r.panels.pass ? "白圈仍是出题位置，金圈仅标出另外两处相近的衣料。" : "不改取色点，仍暂缓。"}</p>` : ""}
        ${choice}${nearest}
        ${c.worst !== undefined ? `<p>四轮原色之间最低契合度 ${c.worst}%。${c.stable ? (c.same ? "四轮选中同一件。" : "各轮有不同的合格衣物。") : ""}</p>` : ""}
        ${r.after ? `<p>参考轻点 ${r.after.recipe.length} 笔，契合度 ${r.after.score}%。</p><p>${[...new Set(r.after.recipe)].map((name) => esc(name) + " × " + r.after.recipe.filter((x) => x === name).length).join("　")}</p>` : ""}
      </details>`;
  }
  function show() {
    const fn = cases.find((t) => t[0] === active)[2];
    const visible = cards.filter(fn);
    if (active === "gain")
      visible.sort((a, b) => {
        const wins = (c) => c.versions.filter((r) => r.choice === "1.1").length;
        return wins(b) - wins(a);
      });
    $("cards").innerHTML = visible
      .map((c) => `<article data-id="${c.id}">${render(c)}</article>`)
      .join("");
    for (const button of document.querySelectorAll("[data-group]"))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.group === active),
      );
  }
  document.querySelector(".controls").addEventListener("click", (event) => {
    const group = event.target.dataset.group;
    if (!group || group === active) return;
    active = group;
    picked.clear();
    show();
  });
  $("cards").addEventListener("click", (event) => {
    const round = Number(event.target.dataset.round);
    if (!round) return;
    const article = event.target.closest("article"),
      id = article.dataset.id;
    const details = article.querySelector("details").open;
    picked.set(id, round);
    article.innerHTML = render(cards.find((c) => c.id === id));
    article.querySelector("details").open = details;
    article
      .querySelector('[data-round="' + round + '"]')
      .focus({ preventScroll: true });
  });
  $("full").onchange = () => {
    const visible = [...document.querySelectorAll("article details[open]")].map(
      (el) => el.closest("article").dataset.id,
    );
    show();
    for (const id of visible)
      document.querySelector('article[data-id="' + id + '"] details').open =
        true;
  };
  $("edge").onchange = () =>
    $("cards").classList.toggle("edge", $("edge").checked);
  document.querySelector("main").addEventListener("click", (event) => {
    const id = event.target.dataset.jump;
    if (!id) return;
    active = event.target.closest("#detail,#panels") ? "held" : "all";
    if (event.target.closest("#panels")) {
      $("clean").checked = false;
      $("cards").classList.remove("clean");
    }
    picked.clear();
    picked.set(id, Number(event.target.dataset.version));
    show();
    const el = document.querySelector('article[data-id="' + id + '"] details');
    el.open = true;
    el.querySelector("summary").focus({ preventScroll: true });
    if (active === "held") el.scrollIntoView({ block: "center" });
    else el.closest("article").scrollIntoView({ block: "start" });
  });
  $("clean").onchange = () =>
    $("cards").classList.toggle("clean", $("clean").checked);
  show();
}
