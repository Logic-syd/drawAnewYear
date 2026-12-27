import { createHash } from "node:crypto";

const minBallots = 3;
const fields = (o, keys) =>
  o &&
  typeof o === "object" &&
  !Array.isArray(o) &&
  Object.keys(o).sort().join(",") === keys;
const pair = (p) =>
  Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

// The version binds the images, layout, prompts, point references and answer key.
// Only public fields and sorted swatches go to the testers' browser.
function prepare(trials) {
  const hash = createHash("sha256").update("danqing-blind-v1");
  const ids = new Set();
  const deck = trials.map(
    ({ id, prompt, image, size, focus, colors, polygons }, index) => {
      if (
        typeof id !== "string" ||
        !id ||
        ids.has(id) ||
        typeof prompt !== "string" ||
        !prompt.trim() ||
        typeof image !== "string" ||
        !/^data:image\/(?:png|jpeg|webp);base64,/i.test(image) ||
        !pair(size) ||
        !size.every((n) => Number.isInteger(n) && n > 0) ||
        !Array.isArray(focus) ||
        focus.length !== 4 ||
        !focus.every(Number.isFinite) ||
        !size.every(
          (n, i) =>
            focus[i] >= 0 && focus[i + 2] > 0 && focus[i] + focus[i + 2] <= n,
        ) ||
        !Array.isArray(colors) ||
        colors.length !== 5 ||
        !colors.every(
          (c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c),
        ) ||
        new Set(colors.map((c) => c.toUpperCase())).size !== 5 ||
        !Array.isArray(polygons) ||
        !polygons.length ||
        !polygons.every(
          (p) =>
            Array.isArray(p) &&
            p.length >= 3 &&
            p.every((q) => pair(q) && q.every((n) => n >= 0 && n <= 1000)),
        )
      ) {
        throw Error("盲测题的编号、图像或参照无效 · " + id);
      }
      ids.add(id);
      hash
        .update(JSON.stringify([id, prompt, size, focus, colors, polygons]))
        .update(image);
      const compare = focus[2] !== size[0] || focus[3] !== size[1];
      return {
        index,
        prompt,
        image,
        size,
        focus,
        compare,
        colors: [...colors].sort(),
      };
    },
  );
  return { version: hash.digest("hex"), deck };
}

function inside([x, y], poly) {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [u, v] = poly[i],
      [a, b] = poly[j];
    if (v > y !== b > y && x < u + ((a - u) * (y - v)) / (b - v)) yes = !yes;
  }
  return yes;
}

function check(ballot, version, trials, voters) {
  if (!fields(ballot, "answers,version,voter") || ballot.version !== version)
    return "答卷版本不符";
  if (typeof ballot.voter !== "string" || !/^[a-f0-9]{32}$/.test(ballot.voter))
    return "答卷编号无效";
  if (voters.has(ballot.voter)) return "同一浏览器重复提交";
  if (
    !Array.isArray(ballot.answers) ||
    ballot.answers.length !== trials.length ||
    !trials.length
  )
    return "题数不符";
  const seen = new Set();
  for (const a of ballot.answers) {
    if (
      !fields(a, "crop,index,ms,picks,point") ||
      !Number.isInteger(a.index) ||
      !trials[a.index] ||
      seen.has(a.index)
    )
      return "题号重复或无效";
    seen.add(a.index);
    const { focus, colors } = trials[a.index];
    if (
      !(
        a.point === null ||
        (pair(a.point) &&
          a.point.every((v, i) => v >= focus[i] && v < focus[i] + focus[i + 2]))
      ) ||
      !Number.isSafeInteger(a.ms) ||
      a.ms < 0 ||
      (trials[a.index].compare
        ? !["better", "same", "worse"].includes(a.crop)
        : a.crop !== null) ||
      !Array.isArray(a.picks) ||
      ![0, 2].includes(a.picks.length) ||
      new Set(a.picks).size !== a.picks.length ||
      !a.picks.every((c) => colors.includes(c))
    )
      return "点击、时间、取景或色票无效";
  }
}

export function summarizeVotes(trials, ballots = []) {
  const { version, deck } = prepare(trials);
  const voters = new Set(),
    rejected = [];
  const rows = trials.map(({ id }) => ({
    id,
    hit: 0,
    fast: 0,
    crop: 0,
    first: 0,
    topTwo: 0,
    none: 0,
  }));
  ballots.forEach((ballot, index) => {
    const reason = check(ballot, version, deck, voters);
    if (reason) return rejected.push({ index, reason });
    voters.add(ballot.voter);
    for (const { index, point, ms, picks, crop } of ballot.answers) {
      const row = rows[index],
        { size, polygons, colors } = trials[index];
      const hit =
        point &&
        polygons.some((poly) =>
          inside(
            point.map((v, i) => (v * 1000) / size[i]),
            poly,
          ),
        );
      if (hit) row.hit++;
      if (hit && ms <= 3000) row.fast++;
      if (crop && crop !== "worse") row.crop++;
      if (picks[0] === colors[0]) row.first++;
      if (picks.includes(colors[0])) row.topTwo++;
      if (!picks.length) row.none++;
    }
  });
  const n = voters.size,
    ready = n >= minBallots && rows.length > 0;
  // Pointing and composition concern individual experiences. Color agreement
  // concerns paintings for which a strict majority picked the recommended color.
  function metric(key, target, majority = false) {
    const total =
      key === "crop"
        ? deck.filter((t) => t.compare).length * n
        : majority && n
          ? rows.length
          : rows.length * n;
    const count = rows.reduce(
      (v, r) => v + (majority ? Number(r[key] > n / 2) : r[key]),
      0,
    );
    return {
      count,
      total,
      percent: total ? Math.round((count * 1000) / total) / 10 : null,
      target,
      passed: ready && total ? 100 * count >= target * total : null,
    };
  }
  const metrics = {
    hit: metric("hit", 90),
    fast: metric("fast", 90),
    crop: metric("crop", 80),
    first: metric("first", 80, true),
    topTwo: metric("topTwo", 95, true),
  };
  const failed =
    Object.values(metrics).some((m) => m.passed === false) ||
    rows.some((r) => r.none > n / 2);
  return {
    version,
    trials: trials.length,
    ballots: n,
    minBallots,
    rejected,
    status: !ready
      ? "pending"
      : failed
        ? "fail"
        : !metrics.crop.total
          ? "pending"
          : "pass",
    metrics,
    rows,
  };
}

// Inlined as plain JavaScript. No server, tracking or network access.
function play({ version, deck }) {
  const byId = (id) => document.getElementById(id);
  const pick = (n) => Math.floor(Math.random() * n);
  function shuffle(items) {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = pick(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const key = "danqing-blind-" + version;
  let ballot;
  try {
    ballot = JSON.parse(localStorage.getItem(key));
  } catch {}
  if (!ballot) {
    const voter = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    ballot = { version, voter, answers: [] };
  }
  const remaining = shuffle(
    deck.filter((t) => !ballot.answers.some((a) => a.index === t.index)),
  );
  function show(stage) {
    for (const section of document.querySelectorAll("section"))
      section.hidden = section.id !== stage;
    const count = ballot.answers.length;
    byId("progress").value = count;
    byId("count").textContent = count + " / " + deck.length;
    window.scrollTo(0, 0);
  }
  function finish() {
    show("end");
    const file = new File(
      [JSON.stringify(ballot)],
      "丹青盲测-" + ballot.voter.slice(0, 8) + ".json",
      { type: "application/json" },
    );
    byId("save").href = URL.createObjectURL(file);
    byId("save").download = file.name;
    if (navigator.canShare?.({ files: [file] })) {
      byId("share").hidden = false;
      byId("share").onclick = async () => {
        try {
          await navigator.share({ files: [file] });
        } catch {}
      };
    }
  }
  function prepareNext() {
    if (!remaining.length) return finish();
    show("ready");
    const t = remaining.pop();
    const [x, y, w, h] = t.focus,
      [W, H] = t.size;
    const go = byId("go");
    go.disabled = true;
    go.textContent = "备画中…";
    const img = new Image();
    function paint(id, crop, maxWidth = 137, maxHeight = 210) {
      const canvas = byId(id);
      const [u, v, a, b] = crop;
      const scale = Math.min(maxWidth / a, maxHeight / b);
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      canvas.style.width = a * scale + "px";
      canvas.style.height = b * scale + "px";
      canvas.width = Math.round(dpr * a * scale);
      canvas.height = Math.round(dpr * b * scale);
      const sx = img.naturalWidth / W,
        sy = img.naturalHeight / H;
      canvas
        .getContext("2d")
        .drawImage(
          img,
          u * sx,
          v * sy,
          a * sx,
          b * sy,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      return canvas;
    }
    img.onerror = () => {
      go.textContent = "载入失败，请重新打开文件";
    };
    img.onload = () => {
      const canvas = paint("find", t.focus);
      const original = [0, 0, W, H];
      const cropSide = pick(2) ? "left" : "right";
      if (t.compare)
        for (const side of ["left", "right"])
          paint(side, side === cropSide ? t.focus : original);
      paint("cloth", t.focus, 245, 243);
      for (const prompt of document.querySelectorAll(".prompt"))
        prompt.textContent = t.prompt;
      let start, answer;
      go.disabled = false;
      go.textContent = ballot.answers.length ? "看下一幅" : "开始看画";
      go.onclick = () => {
        show("locate");
        start = performance.now();
      };
      function locate(point) {
        if (answer) return;
        answer = {
          index: t.index,
          point,
          ms: Math.ceil(performance.now() - start),
          picks: [],
        };
        show("color");
      }
      canvas.onclick = (e) => {
        const r = canvas.getBoundingClientRect();
        const ratio = (a, b) => Math.max(0, Math.min(0.999999, a / b));
        locate([
          x + w * ratio(e.clientX - r.left, r.width),
          y + h * ratio(e.clientY - r.top, r.height),
        ]);
      };
      byId("skip").onclick = () => locate(null);
      const swatches = byId("swatches");
      swatches.replaceChildren();
      const next = byId("next");
      next.disabled = true;
      for (const color of shuffle(t.colors)) {
        const b = document.createElement("button");
        b.style.backgroundColor = color;
        b.ariaLabel = "色样 " + (swatches.children.length + 1);
        b.onclick = () => {
          const i = answer.picks.indexOf(color);
          if (i >= 0) answer.picks.splice(i, 1);
          else if (answer.picks.length < 2) answer.picks.push(color);
          [...swatches.children].forEach((el, j) => {
            const pos = answer.picks.indexOf(el.dataset.color);
            el.textContent = pos < 0 ? "" : pos + 1;
            el.ariaPressed = String(pos >= 0);
          });
          next.disabled = answer.picks.length !== 2;
        };
        b.dataset.color = color;
        swatches.append(b);
      }
      function record(crop) {
        answer.crop = crop;
        ballot.answers.push(answer);
        try {
          localStorage.setItem(key, JSON.stringify(ballot));
        } catch {}
        prepareNext();
      }
      // Comparing two identical views would inflate the score for free.
      next.onclick = () => (t.compare ? show("compare") : record(null));
      byId("none").onclick = () => {
        answer.picks = [];
        next.onclick();
      };
      for (const btn of document.querySelectorAll("[data-side]")) {
        const side = btn.dataset.side;
        btn.onclick = () =>
          record(
            side === "same" ? "same" : side === cropSide ? "better" : "worse",
          );
      }
    };
    img.src = t.image;
  }
  byId("compareHelp").hidden = !deck.some((t) => t.compare);
  byId("progress").max = deck.length || 1;
  if (!deck.length) show("empty");
  else prepareNext();
}

export function blindPage(trials) {
  const data = JSON.stringify(prepare(trials)).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="zh-CN">
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<title>妈妈的新衣 · 看画小测</title>
<style>
*{box-sizing:border-box}
:root{color:#193e37;background:#f3ecdb;font:16px/1.6 system-ui,sans-serif}
body{margin:0 auto;max-width:470px}
main{padding:18px 12px}
header{display:flex;align-items:center;gap:12px;padding:0 6px 12px}
.seal{font:bold 20px/1.5 serif;background:#ae3924;color:#fff4d8;border:3px double #f5dfb9;width:38px;text-align:center;border-radius:6px;transform:rotate(-5deg)}
#count{margin-left:auto;font-variant-numeric:tabular-nums;color:#855735}
progress{display:block;width:100%;height:4px;accent-color:#b7452a;margin-bottom:12px}
section{padding:17px 9px;border-radius:10px;text-align:center;background:#fffcf3;border:1px solid #e1d3b8;box-shadow:0 8px 26px #6c4a1610}
h1,.prompt{font:600 23px/1.5 Georgia,"Songti SC",serif;margin:3px auto 10px}
p{margin:7px auto 14px}
small{font-size:14px;color:#86502d;letter-spacing:1px}
.intro{padding:26px 8%;text-align:left}
.intro small{letter-spacing:0}
.intro h1{font-size:30px}
button,a{font:inherit;text-decoration:none;cursor:pointer;touch-action:manipulation;color:#fff9e3;border:0;border-radius:9px;background:#16574d;min-height:46px;padding:8px 10px;display:inline-grid;place-items:center}
[hidden]{display:none}
button:disabled{opacity:.42;cursor:default}
.primary{display:grid;width:92%;background:#a53420;margin:16px auto 5px}
.intro .primary{width:100%}
.secondary{background:transparent;color:#705136;text-decoration:underline;text-underline-offset:5px}
.frame{display:grid;place-items:center;min-height:230px;background:#eee3cb;border:1px solid #ddc9a7;border-radius:5px}
canvas{display:block;max-width:100%;box-shadow:0 3px 4px #44320e25;touch-action:manipulation}
#find{cursor:crosshair}
#cloth{margin:auto}
#swatches,.split{display:flex;gap:5px;justify-content:center;margin:10px auto}
#swatches button{width:17%;aspect-ratio:1/1;border-radius:50%;border:3px solid #fffcf3;box-shadow:0 0 0 1px #8e785955;text-shadow:0 1px 3px black,0 -1px 3px black;font:bold 20px/1 sans-serif;color:white}
#swatches [aria-pressed=true]{box-shadow:0 0 0 2px #ad3824}
.split>*{flex:1}
.split button{padding:6px}
</style>
<main>
<header><span class="seal">丹</span><strong>妈妈的新衣 · 看画小测</strong><span id="count"></span></header>
<progress id="progress"></progress>
<section hidden id="ready" class="intro">
<small>画个中国年</small>
<h1>帮妈妈挑新衣</h1>
<p>① 看题后，尽快在画里点一下那件衣服。只有这一步计时。</p>
<p>② 选两种最像衣料的颜色。</p>
<p id="compareHelp">③ 遇到两幅取景，选看得更清楚的一幅。</p>
<small>每幅都可以停下来休息。用同一浏览器独立完成一次，最后下载匿名答卷。</small>
<button class="primary" id="go" disabled>备画中…</button>
</section>
<section hidden id="locate">
<small>一 · 点衣服</small><h1 class="prompt"></h1>
<div class="frame"><canvas id="find"></canvas></div>
<button class="secondary" id="skip">找不到这件衣服</button>
</section>
<section hidden id="color">
<small>二 · 挑颜色</small><h1 class="prompt"></h1>
<canvas id="cloth"></canvas>
<p>依次选最像、第二像的颜色<br><small>再点一次可以取消</small></p>
<div id="swatches"></div>
<button id="next" class="primary">选好了</button>
<button id="none" class="secondary">都不像</button>
</section>
<section hidden id="compare">
<small>三 · 比取景</small><h1 class="prompt"></h1>
<p>哪边更容易认出这件衣服？</p>
<div class="split"><div class="frame"><canvas id="left"></canvas></div><div class="frame"><canvas id="right"></canvas></div></div>
<div class="split"><button data-side="left">左边</button><button data-side="same">差不多</button><button data-side="right">右边</button></div>
</section>
<section hidden id="end" class="intro">
<small>全卷完成</small><h1>谢谢你陪妈妈看画</h1>
<p>答卷只保存在你的设备上。请把下载的 JSON 文件交给邀请你的人。</p>
<a class="primary" id="save">下载答卷</a>
<button id="share" class="secondary" hidden>分享答卷文件</button>
</section>
<section hidden id="empty">本批暂无可盲测题目</section>
</main>
<script>(${play.toString()})(${data})</script>
</html>`;
}
