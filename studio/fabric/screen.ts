import type { Proof } from "../screening/colour.ts";
import type { Selection } from "../screening/decision.ts";
import { recommended } from "./select.ts";
import type { Textile } from "./texture.ts";
import { strToU8 } from "fflate";
import { neighbors } from "./order.ts";

type Entry = Textile & { web?: Proof; folder: string; source: string };
type Input = {
  name: string;
  folder: string;
  reason: string;
  duplicateOf?: string;
  selection?: Selection;
  files?: Record<string, Uint8Array>;
};

export async function identity(file: Blob) {
  // Exact bytes only. Similar-looking paintings, alternative scans and
  // duplicate names must still be analysed separately. In insecure local
  // contexts a missing WebCrypto API must not block processing.
  if (!globalThis.crypto?.subtle) return;
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
  );
  return Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
}
export const json = (data: unknown) => strToU8(JSON.stringify(data, null, 2));
export const csv = (s: unknown) =>
  '"' +
  String(s ?? "")
    .replace(/^([\s]*[=+@-])/, "'$1")
    .replaceAll('"', '""') +
  '"';
const table = (data: unknown[][]) =>
  strToU8("\ufeff" + data.map((r) => r.map(csv).join(",")).join("\r\n"));

export function screen(rows: Input[], palette: Entry[], version = "1.1") {
  const byFolder = new Map(palette.map((p, j) => [p.folder, { p, no: j + 1 }]));
  const counts = {
    ready: 0,
    held: 0,
    missing: 0,
    duplicate: 0,
    ...(version === "1.2" || version === "1.3" ? { skipped: 0 } : {}),
  };
  const items = rows.map((row) => {
    const ref = byFolder.get(row.folder);
    const p = ref?.p;
    const state = row.duplicateOf
      ? "duplicate"
      : (version === "1.2" || version === "1.3") &&
          row.selection?.keep === false
        ? "skipped"
        : !p
          ? "missing"
          : recommended(p)
            ? "ready"
            : "held";
    if (state === "skipped" && p) throw Error("跳过的画不能出题");
    counts[state] = (counts[state] ?? 0) + 1;
    return {
      folder: row.folder,
      source: row.name,
      state,
      selection: row.selection,
      duplicateOf: row.duplicateOf,
      question: ref?.no,
      prompt: p?.frame?.prompt,
      color: p?.color,
      file: p?.frame?.file,
      reasons: p
        ? (p.fabric?.reasons ?? ["未分析衣料"])
        : [row.reason || "未找到可用衣色"],
      basis: p?.fabric?.basis,
      ...(p?.web ? { web: p.web } : {}),
      notice: p && row.reason ? row.reason : undefined,
    };
  });
  const spacing = (list: Entry[]) =>
    neighbors(list).map(({ a, b, distance, overlap }) => ({
      folders: [a.folder, b.folder],
      distance,
      overlap,
    }));
  return {
    version,
    counts,
    items,
    adjacent: {
      all: spacing(palette),
      ready: spacing(palette.filter(recommended)),
    },
  };
}

export function selectionTable(rows: Input[]) {
  return table([
    ["目录", "原画", "选画", "原因", "可用衣物数"],
    ...rows.map((r) => [
      r.folder,
      r.name,
      r.duplicateOf
        ? "重复"
        : !r.selection
          ? "未完成"
          : r.selection.keep
            ? "入选"
            : "跳过",
      r.selection?.reason ?? r.reason,
      r.selection?.eligible.length,
    ]),
  ]);
}

export function questions(
  palette: Entry[],
  others: Entry[],
  detailed: boolean,
) {
  const web = [...palette, ...others].some((p) => p.web);
  return table([
    [
      "目录",
      "原画",
      "选题",
      "人物编号",
      "人物",
      "层次",
      "衣物",
      "色系",
      "原色",
      "取样X",
      "取样Y",
      "笔数",
      "契合度",
      "参考配方",
      "题干",
      "取景",
      "取景X",
      "取景Y",
      "取景宽",
      "取景高",
      "框内取样X",
      "框内取样Y",
      "题图文件",
      "画框内衣物占比%",
      "提示",
      ...(detailed ? ["批量筛选", "暂缓原因", "择色依据", "调整取色点"] : []),
      ...(web ? ["网页调色版本", "白圈验色"] : []),
    ],
    ...[...palette, ...others].map((p, k) => [
      p.folder,
      p.source,
      k < palette.length ? "首选" : "备选",
      p.garment?.owner,
      p.garment?.wearer?.cue,
      p.garment?.layer,
      p.garment?.label,
      p.garment?.tone,
      p.color,
      ...p.sample,
      p.recipe.length,
      p.score,
      p.recipe.join(" · "),
      p.frame?.prompt ?? "",
      p.frame?.mode === "detail" ? "局部" : "全画",
      ...(p.frame?.focus ?? ["", "", "", ""]),
      ...(p.frame?.localSample ?? ["", ""]),
      p.frame?.file ?? "",
      p.frame?.areaPercent ?? "",
      p.frame?.small ? "衣物偏小" : "",
      ...(detailed
        ? [
            k >= palette.length ? "备选" : recommended(p) ? "推荐" : "暂缓",
            p.fabric?.reasons.join("，"),
            p.fabric?.basis,
            p.fabric?.original || p.web?.status === "moved" ? "是" : "否",
          ]
        : []),
      ...(web
        ? [
            p.web?.engine,
            p.web
              ? {
                  stable: "通过",
                  moved: "移点后通过",
                  review: "需复核",
                  blocked: "未通过",
                }[p.web.status]
              : "",
          ]
        : []),
    ]),
  ]);
}

// A small package contains only the clean question frames, the answer key
// and table. Full source coordinates stay alongside crop-local coordinates.
export function readyFiles(items: Input[], palette: Entry[]) {
  const ready = palette.filter(recommended);
  if (!ready.length) throw Error("本批没有推荐题");
  const source = new Map(
    items
      .filter((r) => r.selection?.keep !== false)
      .map((row) => [row.folder, row.files]),
  );
  const files: Record<string, Uint8Array> = {
    "palette.json": json(ready),
    "questions.csv": questions(ready, [], true),
  };
  for (const p of ready) {
    const path = p.frame?.file;
    if (
      !path?.startsWith(p.folder + "/") ||
      !/^\d+\/(?:image|frames\/\d+)\.png$/.test(path)
    )
      throw Error("题图路径不匹配");
    const bytes = source.get(p.folder)?.[path.slice(p.folder.length + 1)];
    if (!bytes?.length || files[path]) throw Error("推荐题图缺失或重复");
    files[path] = bytes;
  }
  return files;
}
