import { reviewRecord } from "./screening/receipt.ts";
import { selection, type Selection } from "./screening/decision.ts";
import { sceneBook, followSwatch } from "./sceneView.ts";
import type { Scene } from "./scene.ts";
import { prepareFrames, type ClothingFrame } from "./autoFrame.ts";
import type { frameAssets, FrameJob } from "./frameAssets.ts";
import { priority, recommended, lead, type Curated } from "./fabric/select.ts";
import { questionAlbum } from "./fabric/album.ts";
declare const ALBUM_STYLES: string;
import {
  clearHistory,
  historyKey,
  historyKeys,
  recalled,
  remember,
} from "./fabric/history.ts";
declare const RECOGNITION_VERSION: string;
import {
  csv,
  identity,
  json,
  questions,
  readyFiles,
  screen,
  selectionTable,
} from "./fabric/screen.ts";
declare const STUDIO_VERSION: string;
const screening = STUDIO_VERSION === "1.2" || STUDIO_VERSION === "1.3";
const fabric = STUDIO_VERSION === "1.1" || screening;
import {
  dyePlan,
  dyeAlternates,
  paletteBanner,
  paletteCSS,
  report,
  type Check,
} from "./report.ts";
import { reviewDyes } from "./wardrobe.ts";
import type { Candidate } from "./audit.ts";
import { planPalette, usableDye } from "./palette.ts";
import { Zip, ZipPassThrough, unzipSync, strToU8 } from "fflate";
declare const WORKER: string, DEMOS: string[][];
const $ = (id: string) => document.getElementById(id)!;
const field = (id: string) => $(id) as HTMLInputElement;
type Item = {
  name: string;
  file?: File;
  status: string;
  row: HTMLDivElement;
  img?: string;
  preview?: string;
  parts: Candidate[];
  swatches: Curated[];
  frames?: ClothingFrame[];
  artwork?: string;
  scene?: Scene;
  aiDyes?: boolean;
  aiModel?: string;
  verification?: unknown;
  checks: Check[];
  thumbnail: string;
  size?: [number, number];
  files?: Record<string, Uint8Array>;
  folder: string;
  reason: string;
  duplicateOf?: string;
  selection?: Selection;
  reused?: boolean;
};
const items: Item[] = [];
const processed = new Map<string, string>();
let palette: ReturnType<typeof dyePlan> = [];
const styles = document.createElement("style");
styles.textContent = paletteCSS;
document.head.append(styles);
function refreshPalette() {
  palette = dyePlan(items);
  $("people").innerHTML = sceneBook(items, palette);
  $("people").hidden = !$("people").innerHTML;
  $("palette").innerHTML = items.length ? paletteBanner(palette, items) : "";
  $("palette").hidden = !items.length;
  $("jump").hidden = !items.length;
  $("toPeople").hidden = $("people").hidden;
  $("toPalette").textContent = "染色题 · " + palette.length;
  const active = fabric && ai.checked && items.length > 0;
  $("screening").hidden = !active;
  if (active) {
    const { counts, items: decisions } = screen(items, palette, STUDIO_VERSION);
    const kept = items.filter((i) => i.selection?.keep).length;
    $("screenSummary").textContent =
      (screening ? "初筛入选 " + kept + " 幅　·　" : "") +
      "推荐 " +
      counts.ready +
      " 题";
    $("screenDetails").textContent =
      (screening ? "跳过 " + counts.skipped + " 幅　·　" : "") +
      "暂缓 " +
      counts.held +
      (screening ? " 题　·　无题或失败 " : " 题　·　未出题 ") +
      counts.missing +
      " 幅　·　重复 " +
      counts.duplicate +
      " 幅";
    const notices = decisions.filter(
      (r) => r.state === "ready" && r.notice,
    ).length;
    $("otherPeople").hidden = notices === 0;
    $("otherPeople").textContent =
      "其中 " + notices + " 幅推荐题里，另有人物身份存疑，已排除相关衣物。";
  }
}
document.addEventListener("click", followSwatch);
const ai = field("ai");
const offlineNotes = $("notes").textContent;
const model = $("vision").querySelector("strong")?.textContent?.trim() || "";
const supportsHistory =
  fabric && !$("vision").hidden && !$("vision").textContent?.includes("SAM 2");
let historyStore: Storage | undefined;
if (supportsHistory && globalThis.crypto?.subtle) {
  try {
    const storage = window.localStorage;
    storage.getItem("danqing/recognition");
    historyStore = storage;
  } catch {
    /* Blocked local storage must not disable live analysis. */
  }
}
let storageIssue = false;
function showHistory() {
  const active = supportsHistory && ai.checked;
  $("history").hidden = !active;
  if (!active) return;
  let count = 0;
  try {
    if (historyStore) count = historyKeys(historyStore).length;
  } catch {
    historyStore = undefined;
  }
  field("reuse").disabled = running || !historyStore;
  if (!historyStore) field("reuse").checked = false;
  field("forget").disabled = running || !count;
  $("historyStatus").textContent = !historyStore
    ? "浏览器未开放本机记录，每次重新识别会计费。"
    : storageIssue
      ? "部分记录未保存，请先导出本批结果。"
      : !field("reuse").checked
        ? "关闭后重新识别会计费，不读写本机的旧记录。"
        : "已记住 " +
          count +
          " 幅，最多 200 幅。只存识别文字和位置，不存图片。沿用时不调用 API。";
}
field("reuse").onchange = showHistory;
$("forget").onclick = () => {
  if (
    !historyStore ||
    running ||
    !confirm("清除工坊保存在本机的识别记录？本批结果仍可导出。")
  )
    return;
  try {
    clearHistory(historyStore);
    storageIssue = false;
  } catch {
    historyStore = undefined;
  }
  showHistory();
};
ai.onchange = () => {
  showHistory();
  $("issueLabel").textContent =
    screening && ai.checked
      ? "直接跳过"
      : fabric && ai.checked
        ? "有提示的图片"
        : "需复核的图片";
  $("regionLabel").textContent = ai.checked ? "识别人物" : "候选蒙版";
  $("passLabel").textContent = ai.checked ? "识别衣物" : "达到 99% 的区域";
  $("resultsLabel").textContent = ai.checked
    ? "妈妈的新衣 · 分析记录"
    : "蒙版题 · 逐画校验";
  $("imageLabel").textContent = ai.checked ? "原画" : "原画　／　留白预览";
  $("countLabel").textContent = ai.checked ? "人物 · 衣物" : "可达 99% 的区域";
  $("notes").textContent = ai.checked
    ? screening
      ? "先看有没有一眼能认出的大片衣色。近黑、杂色太碎或只剩小块的画会直接跳过，保留原画和原因。入选后再取色、验证配方。"
      : "金圈为首选色。自动取景会保留人物和衣物，小屏上偏小的衣物只作备选。导出的题图不带白圈。"
    : offlineNotes;
  $("privacy").textContent = ai.checked
    ? "AI 人物识别 · 发送缩略图"
    : "本机离线处理 · 图片不上传";
};
const workerUrl = URL.createObjectURL(
  new Blob([WORKER], { type: "text/javascript" }),
);
let worker = new Worker(workerUrl),
  running = false;
const filePattern = /\.(jpe?g|png|webp)$/i;
const demoFile = ([name, b64]: string[]) =>
  new File([Uint8Array.from(atob(b64), (s) => s.charCodeAt(0))], name, {
    type: "image/jpeg",
  });
($("scene") as HTMLImageElement).src = URL.createObjectURL(demoFile(DEMOS[2]));
const done = (i: Item) => i.status === "已完成" || !!i.reason;
const passed = (i: Item) => i.parts.filter((p) => p.score >= 99).length;
function update() {
  ai.disabled = running || !!items.length;
  if (!running) showHistory();
  else field("reuse").disabled = field("forget").disabled = true;
  const complete = items.filter(done).length;
  $("empty").hidden = !!items.length;
  $("done").textContent = complete + (running ? " / " + items.length : "");
  $("regions").textContent = String(
    items.reduce(
      (n, i) =>
        n + (ai.checked ? (i.scene?.people.length ?? 0) : i.parts.length),
      0,
    ),
  );
  $("pass").textContent = String(
    items.reduce(
      (n, i) => n + (ai.checked ? (i.scene?.regions.length ?? 0) : passed(i)),
      0,
    ),
  );
  $("issues").textContent = String(
    items.filter((i) =>
      screening && ai.checked
        ? i.selection?.keep === false
        : !i.duplicateOf && i.reason,
    ).length,
  );
  field("exportReady").disabled = running || !palette.some(recommended);
  const progress = $("progress") as HTMLProgressElement;
  progress.hidden = !running;
  progress.max = items.length || 1;
  progress.value = complete;
  for (const id of ["clear", "export", "report"])
    field(id).disabled = running || !items.length;
  for (const id of ["open", "folder", "demo"]) field(id).disabled = running;
}
function show(i: Item) {
  i.row.innerHTML =
    '<div class="row"><img class="thumb" alt=""><span></span></div><div></div><div></div><div></div>';
  const img = i.row.querySelector("img")!;
  if (i.img) img.src = i.img;
  else img.hidden = true;
  if (i.preview && !ai.checked) {
    const preview = new Image();
    preview.src = i.preview;
    preview.className = "thumb";
    preview.alt = "留白";
    img.after(preview);
  }
  i.row.querySelector("span")!.textContent = i.name;
  const [, swatches, n, state] = i.row.children;
  const samples = i.scene
    ? i.swatches
        .filter(usableDye)
        .sort(
          (a, b) =>
            Number(!!a.frame?.small) - Number(!!b.frame?.small) ||
            priority(b) - priority(a),
        )
    : i.parts;
  for (const [k, p] of samples.entries()) {
    const sw = document.createElement("i");
    sw.className = "swatch";
    sw.style.background = p.color;
    if (!k && !("frame" in p && p.frame?.small)) sw.classList.add("lead");
    const what =
      "name" in p
        ? p.name
        : (p.garment?.wearer?.cue ?? "") + "的" + (p.garment?.label ?? "衣物");
    sw.title = what + " · " + p.color + " · " + p.score + "%";
    swatches.append(sw);
  }
  n.textContent = i.scene
    ? i.scene.people.length + " 人 · " + i.scene.regions.length + " 件"
    : i.parts.length
      ? passed(i) + " / " + i.parts.length
      : "—";
  const ready = fabric && i.scene && lead(i.swatches);
  state.textContent =
    ready && recommended(ready)
      ? i.reason
        ? "已推荐 · 同画其他人物身份存疑"
        : "已推荐"
      : i.selection?.keep === false
        ? "跳过 · " + i.reason
        : i.reason || i.status;
  if (i.reused) state.textContent += " · 本机沿用";
  state.className =
    i.duplicateOf || i.selection?.keep === false
      ? "duplicate"
      : i.reason
        ? "flag"
        : "good";
}
function add(file: File, reason = "") {
  const row = document.createElement("div");
  row.className = "grid";
  const i: Item = {
    file,
    name: file.webkitRelativePath || file.name,
    parts: [],
    swatches: [],
    checks: [],
    thumbnail: "",
    row,
    status: "排队中",
    folder: String(items.length + 1).padStart(4, "0"),
    reason,
  };
  row.id = "art-" + i.folder;
  items.push(i);
  $("rows").append(row);
  show(i);
}
function workerRequest<T>(data: object, ms: number) {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("处理超时")), ms);
    worker.onmessage = (e) => {
      clearTimeout(timeout);
      if (e.data.error && "kind" in data) reject(Error(e.data.error));
      else resolve(e.data);
    };
    worker.onerror = () => {
      clearTimeout(timeout);
      reject(Error("浏览器不支持离线分析"));
    };
    worker.postMessage(data);
  });
}
async function run(input: File[]) {
  if (running) return;
  running = true;
  storageIssue = false;
  $("jump").hidden = true;
  $("people").hidden = true;
  $("palette").hidden = true;
  $("screening").hidden = true;
  update();
  $("status").textContent = "正在读取文件…";
  const start = items.length;
  try {
    for (const f of input) {
      if (filePattern.test(f.name)) {
        add(f);
        continue;
      }
      if (!/\.zip$/i.test(f.name)) continue;
      try {
        if (f.size > 512e6) throw Error();
        let sum = 0;
        const unpacked = unzipSync(new Uint8Array(await f.arrayBuffer()), {
          filter: (e) => {
            if (!filePattern.test(e.name) || /(^|\/)\.|__MACOSX/.test(e.name))
              return false;
            sum += e.originalSize;
            if (sum > 512e6) throw Error();
            return true;
          },
        });
        if (!Object.keys(unpacked).length) add(f, "压缩包内无支持的图片");
        for (const [name, data] of Object.entries(unpacked))
          add(new File([new Uint8Array(data)], name));
      } catch {
        add(f, "压缩包损坏或超过 512 MB");
      }
    }
    for (const i of items.slice(start)) {
      if (i.reason) continue;
      i.status = screening && ai.checked ? "筛画中" : "分析中";
      show(i);
      update();
      $("status").textContent =
        (screening && ai.checked ? "正在识人、筛画　" : "正在分析　") + i.name;
      try {
        const digest =
          fabric && ai.checked && i.file ? await identity(i.file) : undefined;
        const original = digest && processed.get(digest);
        if (original) {
          i.duplicateOf = original;
          i.reason = "与第 " + Number(original) + " 幅相同，已跳过";
          continue;
        }
        const key =
          digest && historyStore && field("reuse").checked
            ? await historyKey(RECOGNITION_VERSION, model, digest)
            : undefined;
        const prior =
          key && historyStore
            ? await recalled(historyStore, key, model)
            : undefined;
        if (prior) $("status").textContent = "正在核对本机记录　" + i.name;
        const result = await workerRequest<any>(
          {
            file: i.file,
            recognition: key ? { model, answers: prior ?? [] } : undefined,
            endpoint: ai.checked ? location.origin + "/segment" : undefined,
            previous: items.flatMap((t) =>
              t.parts[0] ? [t.parts[0].color] : [],
            ),
          },
          ai.checked ? 420000 : 60000,
        );
        if (result.error) {
          i.reason = ai.checked ? result.error : "无法解析图片";
          continue;
        }
        const { files, thumb, checks, thumbnail, recognition, ...meta } =
          result;
        const size: [number, number] = [meta.w, meta.h];
        const scene: Scene | undefined = meta.vision
          ? { people: meta.vision.people, regions: meta.vision.garments }
          : undefined;
        const decision =
          screening && scene ? selection(scene.regions) : undefined;
        if (decision) meta.vision.selection = decision;
        const skip = decision?.keep === false;
        if (skip && (meta.swatches?.length || meta.parts?.length))
          throw Error("跳过的画不应有题目");
        if (decision?.keep) {
          i.status = "入选 · 验证配方";
          show(i);
          $("status").textContent = "入选，正在制作题图　" + i.name;
        }
        const reviewed = skip
          ? []
          : reviewDyes(i.name, size, meta.swatches ?? []);
        const job: FrameJob | undefined =
          scene && !skip
            ? {
                kind: "frames",
                image: files["image.png"],
                scene,
                plan: prepareFrames(size, scene, reviewed, i.folder),
                folder: i.folder,
                legacy: STUDIO_VERSION === "0.9",
              }
            : undefined;
        const assets = job
          ? await workerRequest<Awaited<ReturnType<typeof frameAssets>>>(
              job,
              90000,
            )
          : undefined;
        const plan = assets?.plan;
        // Publish a row only after the clean images and their metadata agree.
        if (plan && assets) {
          Object.assign(files, assets.crops);
          meta.vision.frames = plan.frames;
        }
        const swatches: Curated[] = plan?.swatches ?? reviewed;
        files["audit.json"] = strToU8(
          JSON.stringify(
            checks.map(({ preview, ...c }: Check) => c),
            null,
            2,
          ),
        );
        files["analysis.json"] = strToU8(
          JSON.stringify(
            {
              version: 1,
              studioVersion: STUDIO_VERSION,
              source: i.name,
              image: "image.png",
              ...meta,
              swatches,
            },
            null,
            2,
          ),
        );
        i.checks = checks;
        i.thumbnail = thumbnail;
        i.size = size;
        i.files = files;
        i.parts = meta.parts;
        i.aiDyes = !!meta.vision;
        i.aiModel = meta.vision?.model;
        i.verification = meta.vision?.verification;
        i.scene = scene;
        i.selection = decision;
        i.frames = plan?.frames;
        i.artwork = assets?.artwork;
        i.swatches = swatches;
        i.img = URL.createObjectURL(new Blob([thumb], { type: "image/png" }));
        i.preview = URL.createObjectURL(
          new Blob([files["preview.png"]], { type: "image/png" }),
        );
        i.status = "已完成";
        if (i.scene) {
          // A failed request must remain retryable. Remember successful
          // analyses only, including a valid decision not to make a question.
          if (digest) processed.set(digest, i.folder);
          if (key && recognition && historyStore) {
            i.reused = recognition.reused;
            if (
              !i.reused &&
              !(await remember(
                historyStore,
                key,
                recognition,
                screening ? reviewRecord : undefined,
              ))
            )
              storageIssue = true;
          } else if (key) storageIssue = true;
          if (skip) i.reason = decision!.reason;
          else if (!i.scene.regions.length) i.reason = "未识别到衣物";
          else if (i.scene.people.some((p) => p.disputed))
            i.reason = "角色判断不一致";
          else if (
            meta.vision.verification?.verdicts?.includes("存疑") ||
            i.scene.people.some((p) => p.kind === "未明")
          )
            i.reason = "部分人物需确认";
          else if (i.scene.regions.every((g) => g.excluded))
            i.reason = "没有符合主题的衣物";
          else if (!i.swatches.some(usableDye))
            i.reason = i.frames?.some((f) => f.warning)
              ? screening
                ? "未找到能代表整件衣料的可用取色点"
                : "取色点太靠边"
              : "未找到可用衣色或配方";
          else if (!i.swatches.some((p) => usableDye(p) && !p.frame?.small))
            i.reason = "衣物偏小，仅作备选";
          if (fabric) {
            const pick = lead(swatches);
            if (pick?.fabric?.reasons.length)
              i.reason =
                "暂缓 · " +
                [...pick.fabric.reasons, i.reason].filter(Boolean).join("，");
          }
        } else if (meta.vision?.sam2?.reason)
          i.reason = "已回退 · " + meta.vision.sam2.reason;
        else if (i.checks.some((c) => c.errors.length)) i.reason = "校验异常";
        else if (!i.parts.length) i.reason = "未识别到独立色块";
        else if (passed(i) === 0) i.reason = "未找到达标配方";
        else if (passed(i) < i.parts.length) i.reason = "部分配方未达标";
      } catch (e) {
        i.reason = (e as Error).message;
        worker.terminate();
        worker = new Worker(workerUrl);
      } finally {
        i.file = undefined;
        show(i);
        update();
      }
    }
    $("status").textContent =
      items.length === start
        ? "未发现支持的图片"
        : "本批处理完成。可继续添加图片，或一次导出所有结果。";
    const reused = items.filter((i) => i.reused).length;
    if (reused)
      $("status").textContent += " 已沿用 " + reused + " 幅本机识别结果。";
  } finally {
    running = false;
    refreshPalette();
    update();
  }
}
for (const [id, picker] of [
  ["open", "files"],
  ["folder", "dir"],
]) {
  $(id).onclick = () => field(picker).click();
  $(picker).onchange = () => {
    const files = Array.from(field(picker).files || []);
    field(picker).value = "";
    run(files);
  };
}
$("demo").onclick = () => run(DEMOS.map(demoFile));
document.ondragover = (e) => {
  e.preventDefault();
  $("drop").classList.add("over");
};
document.ondragleave = () => $("drop").classList.remove("over");
document.ondrop = (e) => {
  e.preventDefault();
  $("drop").classList.remove("over");
  run(Array.from(e.dataTransfer?.files || []));
};
$("clear").onclick = () => {
  if (!confirm("清空本次分析记录？")) return;
  for (const i of items) {
    i.row.remove();
    if (i.img) URL.revokeObjectURL(i.img);
    if (i.preview) URL.revokeObjectURL(i.preview);
  }
  items.length = 0;
  processed.clear();
  refreshPalette();
  $("status").textContent = "";
  update();
};
// Keep PNGs uncompressed. Stream the ZIP entries into Blob parts to avoid
// allocating two contiguous copies of a batch of high-resolution pictures.
function archive(files: Record<string, Uint8Array>) {
  const parts: BlobPart[] = [];
  let complete = false;
  const writer = new Zip((error, chunk, final) => {
    if (error) throw error;
    parts.push(chunk as Uint8Array<ArrayBuffer>);
    complete = final;
  });
  const entries = Object.entries(files);
  if (
    entries.length >= 65535 ||
    entries.reduce(
      (bytes, [name, data]) => bytes + data.length + 2 * name.length + 150,
      0,
    ) >= 0xffffffff
  )
    throw Error("压缩包太大");
  for (const [name, bytes] of entries) {
    const entry = new ZipPassThrough(name);
    writer.add(entry);
    entry.push(bytes, true);
  }
  writer.end();
  if (!complete) throw Error("打包中断");
  return new Blob(parts, { type: "application/zip" });
}
function saveArchive(files: Record<string, Uint8Array>, name: string) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(archive(files));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
$("exportReady").onclick = async () => {
  if (running || !fabric || !ai.checked) return;
  running = true;
  update();
  $("status").textContent = "正在打包推荐题…";
  await new Promise((resolve) => setTimeout(resolve, 40));
  try {
    const ready = readyFiles(items, palette);
    const choices = palette.filter(recommended);
    ready["题目一览.html"] = strToU8(
      questionAlbum(ALBUM_STYLES, choices, [], STUDIO_VERSION),
    );
    saveArchive(ready, "丹青工坊-推荐题.zip");
    $("status").textContent =
      "已导出 " +
      choices.length +
      " 题。解压整个文件夹，打开「题目一览.html」看题图、取色点和配方。";
  } catch {
    $("status").textContent = "推荐题打包失败，请检查题图或分批导出。";
  } finally {
    running = false;
    update();
  }
};
$("export").onclick = async () => {
  running = true;
  update();
  $("status").textContent = "打包中…";
  await new Promise((r) => setTimeout(r, 40));
  try {
    const files: Record<string, Uint8Array> = {};
    const rows: unknown[][] = [
      [
        "目录",
        "图片",
        "状态",
        "区域",
        "面积百分比",
        "目标色",
        "取样X",
        "取样Y",
        "契合度",
        "参考配方",
        "蒙版",
        "首选",
      ],
    ];
    for (const i of items) {
      for (const [name, data] of Object.entries(i.files || {}))
        files[i.folder + "/" + name] = data;
      const prefix = [i.folder, i.name, i.reason || i.status];
      if (!i.parts.length) rows.push(prefix);
      for (const p of i.parts)
        rows.push([
          ...prefix,
          p.name,
          p.areaPercent,
          p.color,
          ...p.sample,
          p.score,
          p.recipe.join(" · "),
          p.mask,
          p === i.parts[0] ? "是" : "",
        ]);
    }
    files["summary.csv"] = strToU8(
      "\ufeff" + rows.map((row) => row.map(csv).join(",")).join("\r\n"),
    );
    files["manifest.json"] = strToU8(
      JSON.stringify(
        items.map((i) => ({
          source: i.name,
          folder: i.files ? i.folder : null,
          review: i.reason,
          ...(i.scene
            ? {
                selection: i.selection,
                people: i.scene.people.length,
                garments: i.scene.regions.length,
                frames: i.frames?.length,
              }
            : {}),
          lead: i.parts[0]?.mask ?? null,
          regions: i.parts.length,
          passed: passed(i),
        })),
        null,
        2,
      ),
    );
    const masks = planPalette(
      items.flatMap((i) =>
        i.parts
          .filter((p, j) => p.passed && i.checks[j]?.errors.length === 0)
          .map((p) => ({ ...p, folder: i.folder, source: i.name })),
      ),
    );
    files["shortlist.json"] = strToU8(JSON.stringify(masks, null, 2));
    files["palette.json"] = strToU8(JSON.stringify(palette, null, 2));
    if (ai.checked) {
      files["people.json"] = strToU8(
        JSON.stringify(
          items.map((i) => ({
            source: i.name,
            folder: i.files ? i.folder : null,
            review: i.reason,
            model: i.aiModel,
            verification: i.verification,
            selection: i.selection,
            ...i.scene,
            size: i.size,
            frames: i.frames,
          })),
          null,
          2,
        ),
      );
      const other = dyeAlternates(items, palette);
      files["alternates.json"] = strToU8(JSON.stringify(other, null, 2));
      files["questions.csv"] = questions(palette, other, fabric);
      if (fabric) {
        files["ready.json"] = json(palette.filter(recommended));
        files["screening.json"] = json(screen(items, palette, STUDIO_VERSION));
        if (screening) files["selection.csv"] = selectionTable(items);
      }
    }
    files["report.html"] = strToU8(report(items, palette));
    saveArchive(files, "丹青工坊-分析结果.zip");
    $("status").textContent = ai.checked
      ? screening
        ? "整批导出完成。selection.csv 记录筛画原因，questions.csv 只含入选画作的题目。"
        : "整批导出完成。打开 report.html 看取景，questions.csv 列出每道题的干净题图和取样位置。"
      : "整批导出完成。染色题见 palette.json，蒙版题见 shortlist.json。";
  } catch {
    $("status").textContent = "打包失败，请分批导出。";
  } finally {
    running = false;
    update();
  }
};

$("report").onclick = () => {
  const link = document.createElement("a");
  link.download = "丹青工坊-自测报告.html";
  link.href = URL.createObjectURL(
    new Blob([report(items, palette)], { type: "text/html;charset=utf-8" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};
