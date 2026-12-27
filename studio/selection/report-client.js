(() => {
  "use strict";
  const get = (id) => document.getElementById(id);
  const {
    pictures,
    summary,
    delivery,
    budget,
    controls,
    stress,
    pending,
    reviews,
    joint,
    protocol,
    comparison,
    stability,
  } = JSON.parse(get("record").textContent);
  const safe = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const number = (n) => n.toLocaleString("en-US");
  const percent = (n) => (100 * n).toFixed(1) + "%";
  const evidenceShare = (n) => (100 * n).toFixed(2) + "%";
  const table = (id, head, rows) => {
    const tr = (cols, tag) =>
      "<tr>" +
      cols.map((c) => "<" + tag + ">" + c + "</" + tag + ">").join("") +
      "</tr>";
    get(id).innerHTML =
      "<table><thead>" +
      tr(head, "th") +
      "</thead><tbody>" +
      rows.map((r) => tr(r, "td")).join("") +
      "</tbody></table>";
  };
  const names = ["第一轮", "第二轮", "第三轮"];
  const count = pictures.length;
  const { first, representative: rep, stats, steps } = summary;
  const total = (field) => stats.reduce((s, p) => s + p[field], 0);
  const card = (label, headline, text) =>
    `<article><h3>${label}</h3><strong>${headline}<span> / ${count}</span></strong><p>${text}</p></article>`;
  const limits = protocol.minimums;
  if (stability) {
    const { prior, current } = stability;
    get("stability").textContent =
      `额外核对同一幅画三次选色有没有明显漂移。${current.qualified} 幅底色全过关，其中 ${current.matched} 幅三次都选了同一件衣物，${current.close} 幅各轮取样的最大 OKLab 色差不超过 ${protocol.evidence.radius}。0.9 同条件通过 ${prior.close} 幅。相近色仍可能有不同的 RGB 值和配方。`;
  }
  get("lead").textContent =
    `同一批 ${count} 幅画，前两轮都选对主衣物和底色的从 ${rep.prior} 幅增至 ${rep.pass} 幅。换一批全新的模型回复后，三轮都选对的有 ${rep.triple} 幅。再加上每轮都通过 AI 看图复核，共 ${joint} 幅。`;
  get("kpis").innerHTML =
    card(
      "两轮都选对主衣物",
      first.pass,
      `0.9 有 ${first.prior} 幅通过，本版多 ${first.gain.length} 幅，退步 ${first.loss.length} 幅。`,
    ) +
    card(
      "两轮的底色也过关",
      rep.pass,
      `0.9 有 ${rep.prior} 幅通过，本版多 ${rep.gain.length} 幅，退步 ${rep.loss.length} 幅。`,
    ) +
    card(
      "三轮的底色都过关",
      rep.triple,
      `三轮都选对主衣物 ${first.triple} 幅，全部通过底色检查的占 ${percent(rep.triple / count)}。`,
    );
  table(
    "trials",
    ["识别", "0.9 主衣物", "1.0 主衣物", "0.9 含底色", "1.0 含底色"],
    stats.map((s, i) => [
      names[i],
      s.priorFirst,
      `<strong>${s.first}</strong>`,
      s.priorRepresentative,
      `<strong>${s.representative}</strong>`,
    ]),
  );
  get("rule").textContent =
    `每列满分 ${count} 幅。预先约定前两轮均通过主衣物至少 ${limits.pairedFirst} 幅，含底色至少 ${limits.pairedRepresentative} 幅，旧版主衣物通过的样本须全部保留。第三轮分别至少 ${limits.liveFirst} 幅和 ${limits.liveRepresentative} 幅。每轮至少出 ${limits.primaryPerRun} 题，盲审通过率以所有画为分母，至少 ${Math.round(100 * limits.reviewAcceptedFraction)}%。`;

  let round = 0,
    mode = 0,
    limit = 6;
  const risks = pictures.filter((r) => r.failed.length);
  const groups = [pictures, pictures.filter((r) => r.gain), risks];
  const find = (id) => pictures.find((r) => r.id === id);
  const pick = (rec, i, side) => rec.attempts[i][side];
  const ready = (p) =>
    p && p.focus && p.sample && /^#[a-f0-9]{6}$/i.test(p.color);
  function canvas(r, p, full = false) {
    const [W, H] = r.size;
    const [x, y, w, h] = full ? [0, 0, W, H] : p.focus;
    const sx = ((p.sample[0] + 0.5 - x) * 100) / w,
      sy = ((p.sample[1] + 0.5 - y) * 100) / h;
    const ratio = w / h;
    const width = full
      ? `min(83vw, ${ratio * 70}vh, 880px)`
      : `min(100cqw, ${100 * ratio}cqh)`;
    return `<span class="canvas" style="aspect-ratio:${w}/${h};width:${width};--diameter:${full ? "22px" : "clamp(12px, 11cqw, 24px)"}">
      <img src="${safe(r.image)}" style="left:${(-100 * x) / w}%;top:${(-100 * y) / h}%;width:${(100 * W) / w}%;height:${(100 * H) / h}%" alt="${safe(r.title)}">
      <i class="ring" style="left:${sx}%;top:${sy}%"></i></span>`;
  }
  function photo(r, j, side) {
    const p = pick(r, j, side);
    if (!ready(p)) return '<div class="letterbox">本轮未出题</div>';
    return `<button type="button" class="photo" data-id="${safe(r.id)}" data-run="${j}" data-side="${side}" aria-label="看《${safe(r.title)}》全画，${safe(p.prompt)}">${canvas(r, p)}</button><div class="strip" style="background:${p.color}"></div>`;
  }
  const example = find("L23");
  get("heroPair").innerHTML =
    ["prior", "now"]
      .map(
        (side, i) =>
          `<div>${photo(example, 0, side)}<div class="legend">${i ? "1.0　橘粉外袍" : "0.9　浅色内搭"}</div></div>`,
      )
      .join("") +
    '<figcaption class="sr">《仙女图》第一轮选色对照</figcaption>';
  const badge = (ok, text) =>
    `<span class="badge${ok ? "" : " bad"}">${safe(text)}</span>`;
  function half(r, j, side) {
    const p = pick(r, j, side);
    const status = !ready(p)
      ? "空缺"
      : !p.first
        ? "偏离主衣物"
        : !p.representative
          ? "底色偏差"
          : !p.judge
            ? "盲审有疑问"
            : "通过";
    return `<div><div class="byline"><b>${side === "prior" ? "0.9" : "1.0"}</b>${badge(p.representative && p.judge, status)}</div>${photo(r, j, side)}
      ${ready(p) ? `<span class="itemname">${safe(p.prompt)}</span><div class="tiny">${p.color}　${p.recipe} 笔 · ${Number(p.score).toFixed(1)}%</div>` : '<div class="tiny">本轮计为未通过</div>'}</div>`;
  }
  const explanation = (p, label, issue) => {
    if (!ready(p)) return `<p><b>${label}</b>　${safe(issue || "无首选")}</p>`;
    let e = p.evidence;
    const evidence = e
      ? `整件同色 ${evidenceShare(e.cloth)}，取样附近 ${evidenceShare(e.neighborhood)}。`
      : "与预标范围未匹配，不计算同色占比。";
    return `<p><b>${label}</b>　${safe(p.why)}。${evidence}原图坐标 ( ${p.sample.join(", ")} )。</p>
      <p>${badge(p.judge, p.judge ? "盲审通过" : "盲审存疑")}　${safe(p.reason || "没有有效答复")}</p>`;
  };
  function record(r) {
    const a = r.attempts[round];
    return `<article class="record" data-name="${safe(r.id)}">
      <h3><span class="id">${safe(r.id)}</span>${safe(r.title)}</h3>
      <p class="meta">预标主衣物　${safe(r.targets.join(" 或 "))}</p>
      <div class="compare">${half(r, round, "prior")}${half(r, round, "now")}</div>
      <details><summary>看原图取样和盲审意见</summary>${explanation(a.prior, "0.9", a.issue)}${explanation(a.now, "1.0", a.issue)}</details></article>`;
  }
  function render() {
    const q = get("query").value.trim().toLowerCase();
    const found = groups[mode].filter((r) =>
      [r.title, r.id].some((t) => t.toLowerCase().includes(q)),
    );
    get("found").textContent = found.length
      ? `${names[round]} · 显示 ${Math.min(limit, found.length)} / ${found.length} 幅。筛选依据为前两轮的进步或三轮中出现的失误。`
      : "没找到匹配的画作，试试清空画名或切换分组。";
    get("cards").innerHTML = found.slice(0, limit).map(record).join("");
    get("more").hidden = found.length <= limit;
    get("more").textContent =
      `再看 ${Math.min(10, Math.max(0, found.length - limit))} 幅`;
    for (const [id, index] of [
      ["runs", round],
      ["filters", mode],
    ])
      Array.from(get(id).children).forEach((el, j) =>
        el.setAttribute("aria-pressed", j === index),
      );
  }
  function buttons(id, labels, action) {
    labels.forEach((s, j) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = s;
      button.addEventListener("click", () => {
        action(j);
        render();
      });
      get(id).appendChild(button);
    });
  }
  buttons("runs", ["第一轮", "第二轮", "第三轮 · 新回复"], (i) => (round = i));
  buttons(
    "filters",
    ["全部", "有进步", "有失误"].map((t, i) => t + " " + groups[i].length),
    (i) => {
      mode = i;
      limit = 6;
    },
  );
  get("more").addEventListener("click", () => {
    limit += 10;
    render();
  });
  get("query").addEventListener("input", () => {
    limit = 6;
    render();
  });
  get("unmarked").addEventListener("change", (e) =>
    document.body.classList.toggle("noMarkers", e.target.checked),
  );
  document.addEventListener("click", (e) => {
    const extra = e.target.closest("[data-extra]");
    if (extra) {
      const r = stress.other
        .concat(stress.missed)
        .find((t) => t.id === extra.dataset.extra);
      get("artTitle").textContent = r.title;
      get("zoom").innerHTML = r.pick
        ? canvas(r, r.pick, true)
        : `<img class="uncropped" src="${safe(r.image)}" alt="${safe(r.title)}">`;
      get("caption").textContent = r.pick
        ? `${r.prompt}　${r.pick.color}　·　${r.reason || "无盲审意见"}`
        : extra.querySelector(".tiny").innerText;
      get("picture").showModal();
      return;
    }
    const button = e.target.closest(".photo");
    if (!button) return;
    const { id, run, side } = button.dataset,
      r = find(id),
      p = pick(r, +run, side);
    get("artTitle").textContent =
      `${r.title}　·　${side === "prior" ? "0.9" : "1.0"}`;
    get("zoom").innerHTML = canvas(r, p, true);
    get("caption").textContent = `${names[+run]}　${p.prompt}　${p.color}`;
    get("picture").showModal();
  });
  render();

  function issue(r, j) {
    const { now: p, issue } = r.attempts[j];
    if (!ready(p)) return issue || "未产生首选";
    if (!p.first) return `首选「${p.prompt}」，预标为${r.targets.join("或")}。`;
    if (!p.representative)
      return `整件同色 ${evidenceShare(p.evidence.cloth)}，取样附近同色 ${evidenceShare(p.evidence.neighborhood)}。`;
    return "盲审存疑。" + (p.reason || "缺少有效答复。");
  }
  for (const r of risks) {
    const button = document.createElement("button"),
      j = r.failed[0];
    button.type = "button";
    button.innerHTML = `<b>${safe(r.id)}　${safe(r.title)}</b><span>${r.failed.map((i) => names[i]).join("、")}</span>${safe(issue(r, j))}`;
    button.addEventListener("click", () => {
      get("query").value = r.id;
      mode = 0;
      round = j;
      limit = 6;
      render();
      get("compare").scrollIntoView();
    });
    get("problems").appendChild(button);
  }
  const totalReview = (key) => reviews.reduce((s, p) => s + p[key], 0);
  const reviewLine = (s, name, full) => [
    name,
    s.prior + " / " + s.priorCount,
    `<strong>${s.current} / ${s.answered}</strong>`,
    percent(s.current / full),
  ];
  table(
    "reviews",
    ["盲审", "0.9 通过 / 出题", "1.0 通过 / 出题", "1.0 通过 / 全画"],
    reviews
      .map((s, i) => reviewLine(s, names[i], count))
      .concat([
        reviewLine(
          {
            prior: totalReview("prior"),
            priorCount: totalReview("priorCount"),
            current: totalReview("current"),
            answered: totalReview("answered"),
          },
          "合计",
          count * reviews.length,
        ),
      ]),
  );
  const loc = controls["control-position"],
    color = controls["control-color"];
  const missed = [...new Set([...loc.missed, ...color.missed])];
  get("calibration").textContent =
    `为检验盲审会不会随口说对，另做两组故意出错的题。白圈移到脸上，识出 ${loc.caught} / ${loc.total} 题。把色条换成另一件衣物的远色，识出 ${color.caught} / ${color.total} 题。${missed.length ? "漏判的画有" + missed.map((id) => "《" + find(id).title + "》").join("、") + "。" : ""}盲审只判断题干、落点和色条是否相符。即使通过，也可能没选中画面里的主衣物。`;
  const min = Math.min(...stats.map((r) => r.least)),
    max = Math.max(...stats.map((r) => r.most));
  get("safety").textContent =
    `三次实际导出共 ${total("usable")} 个可用候选，含 ${total("primary")} 道首选和 ${total("alternates")} 个备选。逐一比对原图像素、无标记题图、白圈坐标和配方。另检验 ${delivery.frames} 件衣物的取景。共 ${steps.colors} 种候选色参与计算，游戏引擎检验了 ${number(steps.mixtures)} 种混合状态。前六笔含长划的 ${number(steps.early)} 种状态，最高 ${Math.max(...stats.map((s) => s.bestEarly))}%。可用候选均有 ${min} 至 ${max} 笔达到 99% 的实测配方。`;
  table(
    "export",
    ["导出", "首选", "备选", "像素核对", "通过配方"],
    delivery.rounds.map((r, j) => [
      names[j],
      r.primary,
      r.alternates,
      r.pixelVerified,
      stats[j].solved,
    ]),
  );
  if (stress) {
    const s = stress.stats,
      others = stress.other;
    const people = others.filter((r) => r.split === "gallery"),
      issued = people.filter((r) => r.prompt),
      controls = others.filter((r) => r.split === "control");
    get("quality").textContent =
      `同一批 ${count} 幅缩至最长边 720 像素，以 JPEG 质量 78% 重压后，重新调用模型。选对主衣物 ${s.first} 幅，底色也过关 ${s.representative} 幅，盲审单独通过 ${stress.accepted} 幅。前两项的预设下限分别为 ${stress.limits.first} 幅和 ${stress.limits.representative} 幅。原图三轮和压缩图一轮，全部通过主衣物、底色和盲审的有 ${pictures.filter((r) => !r.failed.length && !stress.missed.some((t) => t.id === r.id)).length} 幅。`;
    get("missedGrid").innerHTML = stress.missed
      .map((r) => {
        const text = r.pick ? `${r.prompt} · ${r.pick.color}` : "未出题";
        return `<button type="button" class="compressed" data-extra="${safe(r.id)}">
        <span class="byline"><b>${safe(r.id)}　${safe(r.title)}</b>${badge(r.blind, r.blind ? "盲审通过" : r.pick ? "盲审存疑" : "无首选")}</span>
        ${ready(r.pick) ? `<span class="compressedArt">${canvas(r, r.pick)}</span><span class="strip" style="background:${r.pick.color}"></span>` : `<span class="compressedArt"><img src="${safe(r.image)}" style="width:100%;height:100%;object-fit:contain" alt="${safe(r.title)}"></span>`}
        <span class="itemname">${safe(text)}</span><span class="tiny">预标为${safe(r.targets)}。${safe(r.reason || "没有通过人物与衣物筛选。")}</span></button>`;
      })
      .join("");
    get("other").insertAdjacentHTML(
      "beforebegin",
      `<p>另取 ${people.length} 幅未参与开发的人物画，生成 ${issued.length} 道首选，其中 ${issued.filter((r) => r.blind).length} 道通过盲审。${controls.length} 幅无合适人物的对照画有 ${controls.filter((r) => r.prompt).length} 幅误出题。</p>`,
    );
    get("extrasNote").textContent =
      `点缩略图可看全画和评语。补充测试单独导入工坊，实际解压比对 ${stress.delivery.pixelVerified} 个可用候选，含 ${stress.delivery.primary} 道首选。面积按整幅画等比缩到 137 × 210 设计单位后的估算值比较，本主题至少 ${others[0].minimumArea} 平方设计单位。`;
    get("other").innerHTML = others
      .map((r) => {
        const ok = r.split === "control" ? !r.prompt && !r.error : r.blind;
        const title = r.error
          ? "识别异常"
          : r.split === "control"
            ? ok
              ? "正确跳过"
              : "误出题"
            : r.prompt
              ? r.blind
                ? "盲审通过"
                : "盲审存疑"
              : "无首选";
        const note =
          r.prompt ||
          (r.split === "control"
            ? "无合适人物的对照画"
            : r.largestCandidate && r.largestCandidate < r.minimumArea
              ? `最大候选面积 ${r.largestCandidate}，低于 ${r.minimumArea}`
              : "本轮未出题");
        const swatch = ready(r.pick)
          ? `<i class="swatch" style="background:${r.pick.color}"></i>`
          : "";
        return `<button type="button" class="extra" data-extra="${safe(r.id)}"><img src="${safe(r.image)}" alt="" loading="lazy">${swatch}<b>${safe(r.title)}</b>${badge(ok, title)}<span class="tiny">${safe(note)}</span></button>`;
      })
      .join("");
  } else if (pending) get("quality").textContent = "加测进行中。";
  if (comparison) {
    get("order").hidden = false;
    const { rows, all, switched, same } = comparison;
    get("pairInfo").textContent =
      `第三轮的 ${all.total} 幅画在两个版本都出了题。每幅用两次新请求，一栏给干净全画，另两栏等大展示白圈和色条。交换两个版本的顺序，再看哪份题更符合醒目主衣料的要求。两次都选中同一版本才记它胜出。两次都选相当或都不合适分开计，其余归入分歧。${same.total} 幅两版取样点和颜色完全相同，其中 ${same.tie} 幅两次都判相当。此项观察模型偏好，未计入主验收。`;
    const line = (label, s) => [
      label + " " + s.total,
      s.current,
      s.prior,
      s.tie,
      s.neither,
      s.split,
    ];
    table(
      "pairResults",
      ["范围", "1.0 胜", "0.9 胜", "相当", "都不合适", "分歧"],
      [line("全部", all), line("换衣物", switched)],
    );
    get("pairReasons").innerHTML = rows
      .filter((v) => v.swapped)
      .map((v) => {
        const r = find(v.id);
        const note = v.votes
          .map(
            (p, j) =>
              `<p>第 ${j + 1} 次，甲为 ${p.firstNew ? "1.0" : "0.9"}。${safe(p.answer.reason)}</p>`,
          )
          .join("");
        return `<h4>${safe(r.title)}　·　${safe(v.outcome)}${["1.0", "0.9"].includes(v.outcome) ? " 胜" : ""}</h4>${note}`;
      })
      .join("");
  }
  const charges = [
    ["原图分析", /^scene$|^verify$/],
    ["0.9 盲审", /^baseline-/],
    ["1.0 盲审", /^review-/],
    ["错题盲审", /^control-/],
    ["补充测试", /^variants/],
    ["全画对比", /^order-/],
  ];
  const bill = Object.entries(budget.prices);
  const cost = (title, rows) => {
    const sum = (k) => rows.reduce((s, [, p]) => s + p[k], 0);
    return [
      title,
      sum("calls"),
      number(sum("input")),
      number(sum("output")),
      sum("usd").toFixed(4),
    ];
  };
  table(
    "bill",
    ["用途", "请求", "输入词元", "输出词元", "美元"],
    charges
      .map(([name, pattern]) =>
        cost(
          name,
          bill.filter(([group]) => pattern.test(group)),
        ),
      )
      .filter((row) => row[1])
      .concat([cost("合计", bill)]),
  );
  const rate = protocol.ratesPerMillion;
  get("estimate").textContent =
    `本次 ${protocol.model} 共 ${budget.calls} 次请求，成功 ${budget.ok} 次，估算 ${budget.estimate.toFixed(4)} 美元。按每百万词元输入 ${rate.input} 美元、缓存读 ${rate.read} 美元、缓存写 ${rate.write} 美元、输出 ${rate.output} 美元计算。${budget.unpriced ? budget.unpriced + " 次未返回用量，按预留上限计。" : ""}以账户账单为准。历史回复的原始费用不计入本版，打开报告和离线回放不会发起付费请求。`;
})();
