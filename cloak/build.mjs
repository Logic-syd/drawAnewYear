import { build } from "esbuild";
import { createHash } from "node:crypto";
import {
  readFileSync as read,
  writeFileSync as write,
  copyFileSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import opentype from "opentype.js";
const font = opentype.loadSync(
  "node_modules/@fontsource/ma-shan-zheng/files/ma-shan-zheng-chinese-simplified-400-normal.woff",
);
const title = font.getPath("画个中国年", 0, 45, 50).toPathData(1);
// Keep the two rows legible in the same reading order as the score.
const seals = ["妈妈已阅", "妙手丹青"].map((words) =>
  [...words]
    .map((glyph, i) => {
      const outline = font.getPath(glyph, 0, 0, 21);
      const { x1, y1, x2, y2 } = outline.getBoundingBox();
      return font
        .getPath(
          glyph,
          (i % 2 ? 10 : -10) - (x1 + x2) / 2,
          (i < 2 ? -10 : 10) - (y1 + y2) / 2,
          21,
        )
        .toPathData(1);
    })
    .join(""),
);
const trial = process.argv.includes("--strokes");
const wechatOnly = process.argv.includes("--wechat");
const fifty = process.argv.includes("--friends50");
const preview = process.argv.includes("--mixing");
if (preview && !fifty) throw Error("调色实验需要 50 题离线版");
if (fifty && (wechatOnly || process.argv.includes("--season")))
  throw Error("请选择一个测试版本");
const selection = fifty ? await import("./friends50.mjs") : null;
const batch = fifty || wechatOnly || process.argv.includes("--season");
if (batch && trial) throw Error("请选择一个题库");
const season = selection
  ? selection.friends
  : batch
    ? (await import("./season.mjs")).season
    : null;
const buildEdition = selection
  ? {
      PLAYTEST_EDITION: JSON.stringify(
        selection.edition + (preview ? ".mix02" : ""),
      ),
    }
  : {};
const opt = {
  bundle: true,
  target: "es2019",
  minify: true,
  define: {
    ...buildEdition,
    MAMA_TEN: "true",
    ...(season && { MAMA_BATCH: JSON.stringify(season) }),
    MAMA_SEALS: JSON.stringify(seals),
    STROKE_TRIAL: String(trial),
    TITLE: JSON.stringify(title),
  },
};
const source = batch ? "cloak/season/" : "cloak/art/";
const files = season
  ? season.map((r) => r.id + ".jpg")
  : readdirSync(source).filter((f) => f.endsWith(".jpg"));
if (batch) files.push("T00.jpg");
const image = (file) =>
  file === "T00.jpg"
    ? read("cloak/T00.jpg")
    : selection
      ? selection.painting(file)
      : read(source + file);
const images = wechatOnly
  ? {}
  : Object.fromEntries(
      files.map((f) => [
        f.slice(0, -4),
        "data:image/jpeg;base64," + image(f).toString("base64"),
      ]),
    );
const licenses = ["spectral.js", "@fontsource/ma-shan-zheng", "svgpath"]
  .map((pkg) => read("node_modules/" + pkg + "/LICENSE", "utf8"))
  .join("\n");
const dir = preview
  ? "web/mixing/play"
  : fifty
    ? "web/friends50"
    : batch
      ? "web/season"
      : trial
        ? "web/cloak-strokes"
        : "web/cloak";
mkdirSync(dir, { recursive: true });
async function page(folder, art) {
  const web = await build({
    ...opt,
    entryPoints: [
      preview
        ? "src/paintPreview.ts"
        : batch
          ? "src/festival/entry.ts"
          : "src/web.ts",
    ],
    plugins: preview
      ? [(await import("../mixing/profile.mjs")).previewCurve]
      : [],
    define: {
      ...opt.define,
      PAINTINGS: JSON.stringify(art),
    },
    write: false,
  });
  const heading = preview
    ? "调色 0.2 · 离线试玩"
    : season
      ? season.length + " 题试玩"
      : "十题试玩";
  const count = season ? String(season.length) : "十";
  const loading = batch
    ? (preview ? "" : read("cloak/trial/panel.html", "utf8")) +
      '<button id="opening" style="position:fixed;inset:0;width:100%;height:100%;margin:0;border:0;background:#971f20;color:#ffe19b;font:20px serif">正在展卷…</button>'
    : "";
  write(
    folder + "/index.html",
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#971f20"><meta name="description" content="从${count}幅古画里找颜色，给妈妈染件新衣。选好颜料，在碟里涂一涂，看你能调得多像。"><title>画个中国年 · 妈妈的新衣｜${heading}</title><style>body{margin:0;background:#971f20}canvas{display:block;touch-action:none}</style>${loading}<canvas aria-label="${batch ? "轻触画面进入调色，选好颜料后在白碟里涂一涂，给妈妈染新衣" : "给妈妈染新衣，先选一种颜料，再点调色盘或来回涂抹"}"></canvas><script>` +
      web.outputFiles[0].text +
      "</script><!--" +
      licenses +
      (season ? "\n" + read("cloak/QR-LICENSE.txt", "utf8") : "") +
      "--></html>",
  );
}
if (batch && !fifty) {
  const { buildWechat } = await import("./wechat.mjs");
  await buildWechat({ dir, source, season, opt, licenses });
}
if (!wechatOnly) await page(dir, images);
if (preview) {
  console.log("调色 0.2 · 独立 50 题试玩", dir + "/index.html");
} else if (batch && !wechatOnly) {
  const site = dir + "/site";
  mkdirSync(site + "/silk", { recursive: true });
  const paths = {};
  for (const file of files) {
    const id = file.slice(0, -4),
      jpg = image(file);
    const hash = createHash("sha256").update(jpg).digest("hex").slice(0, 12);
    const asset = "silk/" + id + "-" + hash + ".jpg";
    write(site + "/" + asset, jpg);
    paths[id] = asset;
  }
  await page(site, paths);
  const dashboard = await build({
    entryPoints: ["src/trial/dashboard.ts"],
    bundle: true,
    minify: true,
    target: "es2019",
    write: false,
    define: {
      ...buildEdition,
      TRIAL_CARDS: JSON.stringify(
        season.map((a) => ({
          id: a.id,
          title: a.title,
          name: a.parts[0].name,
          color: a.parts[0].color,
        })),
      ),
    },
  });
  const report = read("cloak/trial/notes.html", "utf8")
    .replace("35 题</span>", season.length + " 题</span>")
    .replace("/*DASHBOARD*/", () => dashboard.outputFiles[0].text);
  write(site + "/notes.html", report);
  write(dir + "/notes.html", report);
  console.log(
    site,
    season.length,
    "题和教学图，另有离线单文件",
    dir + "/index.html",
  );
} else if (!batch) {
  mkdirSync(dir + "/minigame/art", { recursive: true });
  await build({
    ...opt,
    entryPoints: ["src/wechat.ts"],
    outfile: dir + "/minigame/game.js",
  });
  for (const file of files)
    copyFileSync("cloak/art/" + file, dir + "/minigame/art/" + file);
  write(
    dir + "/minigame/game.json",
    JSON.stringify({ deviceOrientation: "portrait", showStatusBar: false }),
  );
  write(dir + "/minigame/LICENSE.txt", licenses);
  write(
    dir + "/project.config.json",
    JSON.stringify({
      ...JSON.parse(read("project.config.json", "utf8")),
      miniprogramRoot: "minigame/",
      projectname: trial ? "nian-mama-strokes" : "nian-mama",
    }),
  );
}
