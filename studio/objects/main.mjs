import { unpack, screenBatch, analyzeSelection, asJson } from "./batch.mjs";
import { report, standalone } from "./report.mjs";

const el = (id) => document.getElementById(id);
let files = [],
  batch;
const config = await fetch("/config").then((r) => r.json());
let spent = config.spent;
function cost() {
  el("budget").textContent = config.budget
    ? "GPT-6.1-sol · 只发送无文件名的缩略图。本次服务上限 $" +
      config.budget +
      "，已估算或预留 $" +
      spent.toFixed(3) +
      "。"
    : "当前只读本机家具记录。要识别新画，启动时须设置调用预算。";
}
cost();
async function recognize(stage, jpeg) {
  const response = await fetch("/api/" + stage, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: jpeg,
  });
  const result = await response.json();
  spent = Math.max(spent, result.spent ?? 0);
  cost();
  if (!response.ok) throw Error(result.error || "请检查图片或工坊服务");
  return result.result;
}

function status(text) {
  el("status").textContent = text;
}
function reset() {
  batch = null;
  el("output").replaceChildren();
  el("measure").hidden = el("exports").hidden = true;
  el("start").disabled = !files.length;
  status("已选 " + files.length + " 个文件，先按家具和可见实面筛画。");
}
for (const id of ["folder", "files"]) {
  el(id).onchange = (e) => {
    files = Array.from(e.target.files);
    e.target.value = "";
    reset();
  };
}
el("limit").onchange = reset;
async function run(screen) {
  const count = el("limit").valueAsNumber;
  if (!Number.isInteger(count) || count < 1 || count > 200)
    return status("请选择 1 到 200 之间的整数");
  const controls = document.querySelectorAll("input,button");
  controls.forEach((e) => (e.disabled = true));
  el("exports").hidden = true;
  const bar = el("progress");
  function progress(n, total) {
    bar.hidden = false;
    bar.max = total;
    bar.value = n;
    status(
      (screen ? "正在筛画和复核结构" : "正在逐件测量颜色") +
        "　" +
        n +
        " / " +
        total,
    );
  }
  try {
    if (screen) {
      reset();
      el("start").disabled = true;
      status("正在整理图片…");
      const sources = await unpack(files);
      progress(0, sources.length);
      batch = await screenBatch(sources, count, recognize, progress);
    } else {
      progress(0, batch.selected.length);
      await analyzeSelection(batch, recognize, progress);
    }
    const pending = batch.selected.filter((r) => !r.detail).length;
    el("measure").hidden = !pending;
    el("measure").textContent =
      (screen ? "分析家具" : "重试未完成的分析") + " · " + pending + " 幅";
    el("output").innerHTML = report(batch);
    el("exports").hidden = false;
    const failed = batch.rows.filter((r) => r.error);
    status(
      failed.length
        ? "有 " + failed.length + " 幅处理失败。" + failed[0].error
        : screen
          ? "筛画完成，已选 " + batch.selected.length + " 幅。"
          : "家具分析完成，可保存离线图册和分析数据。",
    );
  } catch (e) {
    status(e.message || "请检查输入文件");
  } finally {
    controls.forEach((e) => (e.disabled = false));
    bar.hidden = true;
  }
}
el("start").onclick = () => run(true);
el("measure").onclick = () => run(false);
function download(ext, content, type) {
  const link = document.createElement("a");
  link.download =
    "给家里添点年味-" +
    (batch.selected.some((r) => r.detail) ? "家具分析" : "选画") +
    "." +
    ext;
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
el("json").onclick = () => download("json", asJson(batch), "application/json");
el("html").onclick = async () => {
  const css = await fetch("/style.css").then((r) => r.text());
  download("html", standalone(batch, css), "text/html;charset=utf-8");
};
