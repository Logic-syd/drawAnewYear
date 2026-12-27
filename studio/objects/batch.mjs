import { unzipSync } from "fflate";
import { rank, shortlist } from "./shortlist.mjs";
import { dataUrl, render } from "./images.mjs";
import { analyze } from "./analyze.mjs";

const imageName = (name) =>
  !/(^|\/)__MACOSX\/|(^|\/)\._/.test(name) && /\.(jpe?g|png|webp)$/i.test(name);
export async function unpack(files) {
  const sources = [];
  let bytes = 0,
    count = 0;
  function account(size) {
    bytes += size;
    if (++count > 200 || size > 48 * 1024 ** 2 || bytes > 600 * 1024 ** 2)
      throw Error("每批最多 200 幅、解压后 600 MB，单图不超过 48 MB");
  }
  for (const f of files) {
    if (imageName(f.name)) {
      account(f.size);
      sources.push(f);
    } else if (/\.zip$/i.test(f.name)) {
      if (f.size > 600 * 1024 ** 2)
        throw Error("请将大于 600 MB 的 ZIP 分批处理");
      const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), {
        filter(entry) {
          if (!imageName(entry.name)) return false;
          account(entry.originalSize);
          return true;
        },
      });
      for (const [name, data] of Object.entries(entries))
        sources.push(new File([data], name.split("/").pop()));
    }
  }
  if (!sources.length) throw Error("未找到 JPG、PNG 或 WebP 原图");
  return sources;
}

async function pool(rows, job, progress) {
  let index = 0,
    done = 0;
  async function next() {
    while (index < rows.length) {
      const row = rows[index++];
      try {
        await job(row);
      } catch (e) {
        row.error = e.message || "图片处理异常";
      }
      progress(++done, rows.length);
    }
  }
  await Promise.all([next(), next(), next()]);
}
export async function screenBatch(
  sources,
  count,
  recognize,
  progress = () => {},
) {
  const rows = sources.map((file) => ({
    file,
    title: file.name.replace(/\.[^.]+$/, ""),
  }));
  const seen = new Set();
  for (const row of rows) {
    try {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        await row.file.arrayBuffer(),
      );
      row.sha = Array.from(new Uint8Array(digest), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      if (seen.has(row.sha)) row.duplicate = true;
      seen.add(row.sha);
    } catch {
      row.error = "文件读取失败";
    }
  }
  await pool(
    rows.filter((r) => !r.duplicate && !r.error),
    async (r) => {
      const { jpeg } = await render(r.file, 448);
      r.thumb = await dataUrl(jpeg);
      r.screen = await recognize("screen", jpeg);
      if (rank(r.screen)) r.structure = await recognize("structure", jpeg);
    },
    progress,
  );
  const selected = shortlist(rows, count);
  selected.forEach((r, i) => {
    r.place = i + 1;
  });
  return { rows, selected };
}
export async function analyzeSelection(
  { selected },
  recognize,
  progress = () => {},
) {
  await pool(
    selected.filter((r) => !r.detail),
    async (row) => {
      delete row.error;
      row.detail = await analyze(row.file, recognize);
      const measured = row.detail.results[0]?.item;
      row.detail.differentKind =
        !!measured && row.structure.kind !== measured.kind;
    },
    progress,
  );
}

export function asJson(batch) {
  return JSON.stringify(
    {
      format: "danqing.furniture.v1",
      selected: batch.selected.map((row) => row.sha),
      rows: batch.rows,
    },
    (key, value) =>
      ["file", "thumb", "photo", "overlay"].includes(key) ? undefined : value,
    2,
  );
}
