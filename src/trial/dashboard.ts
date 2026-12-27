import { localKeyFor } from "../edition.ts";
import {
  blankReport,
  cardRecord,
  decodeReport,
  depthLabels,
  encodeReport,
  localDay,
  mergeReport,
  summarize,
  tokenPattern,
  type Report,
} from "./records.ts";
import { formatTime } from "./diary.ts";

declare const TRIAL_CARDS: {
  id: string;
  title: string;
  name: string;
  color: string;
}[];
const cards = TRIAL_CARDS;
const ids = new Set(cards.map((t) => t.id));
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const field = (id: string) => el(id) as HTMLInputElement;
const prompt = (s: string) => (el("prompt").textContent = s);
const localKey = localKeyFor("nian.cloak.notes.import.v1");
const manual = new Map<string, Report>();
let live = new Map<string, Report>(),
  sample = false;
const admin =
  !!document.querySelector('meta[name="playtest-receiver"]') &&
  (location.protocol === "https:" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
el("admin").hidden = !admin;

function metric(title: string, value: string, help: string) {
  const box = document.createElement("div");
  for (const [tag, line] of [
    ["h3", title],
    ["strong", value],
    ["small", help],
  ]) {
    const node = document.createElement(tag);
    node.textContent = line;
    box.append(node);
  }
  el("summary").append(box);
}
function graph(
  target: string,
  labels: string[],
  values: number[],
  total: number,
) {
  const group = el(target);
  group.replaceChildren();
  values.forEach((v, i) => {
    const bar = document.createElement("div");
    bar.className = "bar";
    const name = document.createElement("span"),
      track = document.createElement("div"),
      value = document.createElement("span");
    name.textContent = labels[i];
    value.textContent = String(v);
    track.className = "track";
    const fill = document.createElement("div");
    fill.className = "fill";
    fill.style.width = (total ? (100 * v) / total : 0) + "%";
    track.append(fill);
    bar.append(name, track, value);
    group.append(bar);
  });
}
function examples() {
  const day = localDay(Date.now());
  const examples: Report[] = [];
  for (let i = 0; i < 16; i++) {
    const r = blankReport("sample" + i, day - 3, i > 12);
    const n = [1, 3, 8, 2, 1, 1, 12, 4, 0, 6, 3, 1, 4, 3, 7, 0][i];
    r.depths[n < 2 ? n : n < 5 ? 2 : n < 10 ? 3 : 4] = 1;
    r.firstDepth = n;
    r.returned = i % 3 === 0;
    if (r.returned || i % 4 !== 0) r.lastDay = day;
    r.activity = {
      card: Math.floor(n / 2),
      invite: Number(n >= 3 || i === 0),
      save: Number(n >= 4),
      friend: Number(i % 3 === 2),
      answer: Number(i % 3 === 2 && !!n),
      today: Number(i % 2 === 0) + Number(r.returned),
      stamp: Number(i % 2 === 0 && !!n) + Number(r.returned && !!n),
    };
    for (let j = 0; j < Math.max(n, 1); j++) {
      const card = cards[(j + 3 * i) % 15];
      const q = cardRecord();
      r.cards[card.id] = q;
      q.views = 1;
      if (!n) continue;
      q.submitted = ((j + i) % 4) + 1;
      q.near = q.submitted > 1 ? 1 : 0;
      q.continued = Number(!!q.near && (i + j) % 3 !== 0);
      q.resumed = q.continued;
      q.cleared = q.submitted - 1 - q.resumed;
      q.started = q.submitted;
      q.resubmitted = q.continued;
      q.saved = Number(n >= 2 && (j + i) % 3 === 1);
      q.recovered = q.continued * q.saved;
      q.skipped = 1 - q.saved;
      if (q.saved && r.firstCollection < 0) r.firstCollection = 45 + i * 13;
    }
    examples.push(r);
  }
  return examples;
}
const headings = [...document.querySelectorAll("th")].map(
  (e) => e.textContent!,
);
let exportRows: (string | number)[][] = [];
function current() {
  const pool = new Map(manual);
  for (const r of live.values()) mergeReport(pool, r);
  return [...pool.values()];
}
function render() {
  el("sampleFlag").hidden = !sample;
  button("sample").textContent = sample ? "退出示例" : "看示例";
  el("load").hidden = sample;
  const filter = field("source").value;
  const list = (sample ? examples() : current()).filter(
    (r) => filter === "all" || (filter === "old") === r.returningPlayer,
  );
  const s = summarize(list);
  el("summary").replaceChildren();
  const pct = (n: number, d: number) =>
    d ? ((n * 100) / d).toFixed(1) + "%" : "—";
  metric(
    "试玩小记",
    s.total + " 份",
    s.players + " 份交过卷，" + s.returning + " 份有旧进度",
  );
  metric(
    "首访又交了第二题",
    pct(s.second, s.first),
    s.second + " / " + s.first + " 份交过首题",
  );
  metric(
    "首次收藏中位用时",
    s.median === null ? "—" : formatTime(s.median),
    "新玩家中 " + s.firstCount + " / " + (s.total - s.returning) + " 份有收藏",
  );
  const day = localDay(Date.now());
  const mature = list.filter(
    (r) => !sample && live.has(r.id) && day > r.firstDay + 1,
  );
  const returns = mature.filter((r) => r.returned).length;
  metric(
    "次日打开",
    s.kept + " 份",
    mature.length
      ? "已满观察期的同步样本 " +
          returns +
          "/" +
          mature.length +
          "，占 " +
          pct(returns, mature.length)
      : "共 " + s.total + " 份，" + (s.total - s.observed) + " 份暂时未知",
  );
  const sessions = s.depths.reduce((a, b) => a + b, 0);
  graph("depths", depthLabels, s.depths, sessions);
  const exact = Array.from(s.firstDepths, (v, n) => ({ n, v })).filter(
    (row) => !!row.v,
  );
  el("firstVisits").hidden = !exact.length;
  graph(
    "firstDetails",
    exact.map((row) => row.n + " 题"),
    exact.map((row) => row.v),
    s.total,
  );
  el("depthNote").textContent =
    "共 " + sessions + " 次试玩，含进行中。每题多次提交只算一题。";
  const q = s.counts;
  const a = s.activity,
    b = s.participants;
  graph(
    "visits",
    ["看年签", "点邀请", "打开同题", "同题交卷"],
    [a.card, a.invite, a.friend, a.answer],
    Math.max(a.card, a.invite, a.friend, a.answer),
  );
  el("socialNote").textContent =
    "从同题入口开始的 " +
    a.friend +
    " 次挑战里，" +
    a.answer +
    " 次交了卷。点邀请含复制链接和打开转发，无法确认实际发送。";
  const repeat = list.filter((r) => (r.activity?.stamp ?? 0) > 1).length;
  graph(
    "dayPlayers",
    ["看过今日色", "盖过日印", "跨日盖印"],
    [b.today, b.stamp, repeat],
    s.total,
  );
  el("dailyNote").textContent =
    b.stamp +
    " 份小记共盖了 " +
    a.stamp +
    " 枚日印，" +
    s.total +
    " 份里有 " +
    repeat +
    " 份在不同日期盖过印。今日一色共打开 " +
    a.today +
    " 次，点保存年签 " +
    a.save +
    " 次。";
  graph(
    "steps",
    ["差一点", "接着画", "再次提交", "补到 99%"],
    [q.near, q.continued, q.resubmitted, q.recovered],
    q.near,
  );
  el("follow").textContent = q.near
    ? "差一点后有 " +
      pct(q.continued, q.near) +
      " 接着画。" +
      (q.resubmitted
        ? "再次提交时有 " + pct(q.recovered, q.resubmitted) + " 过线。"
        : "暂时没有再次提交。")
    : "提交到 98.0%～98.9% 后开始统计。";
  const sort = field("sort").value as
    | "retries"
    | "skipped"
    | "near"
    | "people"
    | "saved"
    | "cleared"
    | "repeaters"
    | "retryRate";
  const order = cards.flatMap((c) => {
    const stat = s.cards[c.id];
    if (!stat) return [];
    return [
      {
        ...c,
        ...stat,
        retryRate: stat.people ? stat.repeaters / stat.people : -1,
      },
    ];
  });
  order.sort(
    (a, b) =>
      b[sort] - a[sort] || b.people - a.people || a.id.localeCompare(b.id),
  );
  const worst = order.slice().sort((a, b) => b.retries - a.retries)[0];
  el("insight").textContent = worst?.retries
    ? "重试最多的是「" +
      worst.name +
      "」，" +
      worst.repeaters +
      " 人共重试 " +
      worst.retries +
      " 次。可左右滑动查看更多。"
    : "重试按同一题首次提交后的额外提交次数计算。";
  el("none").hidden = !!order.length;
  const rows = el("rows");
  rows.replaceChildren();
  exportRows = [["画作", ...headings]];
  for (const x of order) {
    const line = [
      x.name,
      x.people,
      x.retries,
      x.repeaters,
      pct(x.repeaters, x.people),
      x.cleared,
      x.skipped,
      x.near,
      x.continued,
      x.resubmitted,
      x.recovered,
      x.saved,
      x.spill,
      x.views,
      x.submitted,
    ];
    const row = document.createElement("tr");
    for (const [i, value] of line.entries()) {
      const td = row.insertCell();
      if (i === 0) {
        const swatch = document.createElement("i");
        swatch.style.background = x.color;
        td.append(swatch);
        td.title = x.title;
      }
      td.append(String(value));
    }
    rows.append(row);
    exportRows.push([x.title, ...line]);
  }
  button("csv").disabled = sample || !order.length;
  button("backup").disabled = sample || !manual.size;
  button("clear").disabled = !manual.size;
  button("disconnect").hidden = !live.size;
  el("loadTitle").textContent =
    manual.size || live.size ? "导入或管理小记" : "导入朋友的试玩小记";
  el("origin").textContent = sample
    ? "只显示演示用的模拟数据。"
    : "本机导入 " +
      manual.size +
      " 份" +
      (admin ? "，测试服读取 " + live.size + " 份" : "") +
      "。相同编号只统计更新的一份。";
}
function store() {
  try {
    if (manual.size)
      localStorage.setItem(
        localKey,
        JSON.stringify([...manual.values()].map(encodeReport)),
      );
    else localStorage.removeItem(localKey);
    return true;
  } catch {
    return false;
  }
}
function refreshLocal() {
  try {
    const codes = JSON.parse(localStorage.getItem(localKey) ?? "[]");
    if (!Array.isArray(codes)) return;
    for (const s of codes) {
      try {
        mergeReport(manual, decodeReport(s, ids));
      } catch {}
    }
  } catch {}
}
function imports(raw: string) {
  if (raw.length > 4_000_000) {
    prompt("内容太长，请分批导入。");
    return;
  }
  refreshLocal();
  let fresh = 0,
    repeat = 0,
    bad = 0;
  for (const [code] of raw.matchAll(tokenPattern)) {
    try {
      if (mergeReport(manual, decodeReport(code, ids))) fresh++;
      else repeat++;
    } catch {
      bad++;
    }
  }
  if (!fresh && !repeat && !bad) {
    prompt("没找到小记。请粘贴朋友发来的完整回执。");
    return;
  }
  const saved = store();
  field("codes").value = "";
  if (fresh) field("source").value = "all";
  prompt(
    "新增或更新 " +
      fresh +
      " 份，跳过重复 " +
      repeat +
      " 份。" +
      (bad ? "另有 " + bad + " 条无效。" : "") +
      (saved ? "" : "当前浏览器无法保存，请先备份。"),
  );
  render();
}
function download(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
button("import").onclick = () => imports(field("codes").value);
button("files").onclick = () => field("picker").click();
field("picker").onchange = async () => {
  const files = Array.from(field("picker").files ?? []);
  field("picker").value = "";
  if (files.reduce((a, f) => a + f.size, 0) > 4_000_000) {
    prompt("文件太大，请分批导入。");
    return;
  }
  try {
    imports((await Promise.all(files.map((f) => f.text()))).join("\n"));
  } catch {
    prompt("读取文件失败。");
  }
};
button("backup").onclick = () => {
  download(
    "妈妈的新衣-小记备份.txt",
    [...manual.values()].map(encodeReport).join("\n"),
    "text/plain;charset=utf-8",
  );
};
button("csv").onclick = () => {
  const table = exportRows
    .map((line) =>
      line.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(","),
    )
    .join("\r\n");
  download(
    "妈妈的新衣-逐题统计.csv",
    "\ufeff" + table,
    "text/csv;charset=utf-8",
  );
};
button("clear").onclick = () => {
  if (
    !confirm("只删除本机看板里导入的小记，保留游戏存档和测试服数据。确认清空？")
  )
    return;
  manual.clear();
  prompt(store() ? "本机导入记录已清空。" : "无法清除，请检查浏览器存储。");
  render();
};
button("sample").onclick = () => {
  sample = !sample;
  field("source").value = "all";
  prompt("");
  render();
};
field("source").onchange = field("sort").onchange = render;
button("disconnect").onclick = () => {
  live.clear();
  prompt("已关闭本页的服务端数据。");
  render();
};
button("fetch").onclick = async () => {
  if (!admin || !field("password").value) return;
  const token = field("password").value;
  field("password").value = "";
  button("fetch").disabled = true;
  const ctrl = new AbortController(),
    timeout = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch("./api/notes", {
      headers: { Authorization: "Bearer " + token },
      credentials: "omit",
      mode: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: ctrl.signal,
    });
    if (!res.ok) throw Error();
    const payload = await res.json(),
      batch = new Map<string, Report>();
    if (!Array.isArray(payload)) throw Error();
    for (const code of payload) mergeReport(batch, decodeReport(code, ids));
    live = batch;
    prompt("已读取 " + live.size + " 份自愿同步的小记。");
    render();
  } catch {
    prompt("读取未成功，请检查测试服连接和管理口令。");
  } finally {
    clearTimeout(timeout);
    button("fetch").disabled = false;
  }
};
function receive() {
  if (!/^#DQ[12]\./.test(location.hash)) return;
  field("codes").value = location.hash.slice(1);
  try {
    history.replaceState(null, "", location.pathname + location.search);
  } catch {}
  sample = false;
  render();
  (el("load") as HTMLDetailsElement).open = true;
  prompt("已收到回执。点「导入小记」记到当前浏览器。");
}
refreshLocal();
if (manual.size) (el("load") as HTMLDetailsElement).open = false;
render();
receive();
addEventListener("hashchange", receive);
