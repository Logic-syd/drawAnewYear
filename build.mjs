import { build, context } from "esbuild";
import {
  cpSync,
  readdirSync,
  copyFileSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import opentype from "opentype.js";
const font = opentype.loadSync(
  "node_modules/@fontsource/ma-shan-zheng/files/ma-shan-zheng-chinese-simplified-400-normal.woff",
);
const title = font.getPath("画个中国年", 0, 45, 50).toPathData(1);
const opt = {
  bundle: true,
  target: "es2019",
  define: { TITLE: JSON.stringify(title) },
  minify: true,
};
for (const dir of ["web", "minigame"]) {
  mkdirSync(dir, { recursive: true });
  if (dir === "minigame")
    copyFileSync("assets/mirror.jpg", dir + "/mirror.jpg");
  writeFileSync(
    dir + "/LICENSE.txt",
    ["spectral.js", "@fontsource/ma-shan-zheng", "svgpath"]
      .map((pkg) => readFileSync("node_modules/" + pkg + "/LICENSE", "utf8"))
      .join("\n"),
  );
}
writeFileSync(
  "minigame/game.json",
  JSON.stringify({ deviceOrientation: "portrait", showStatusBar: false }),
);
await build({
  ...opt,
  entryPoints: ["src/wechat.ts"],
  outfile: "minigame/game.js",
});
cpSync("assets/art", "minigame/art", { recursive: true });
const images = Object.fromEntries(
  ["mirror.jpg", ...readdirSync("assets/art").map((f) => "art/" + f)].map(
    (file) => [
      file.split("/").pop().slice(0, -4),
      "data:image/jpeg;base64," +
        readFileSync("assets/" + file).toString("base64"),
    ],
  ),
);
const web = {
  ...opt,
  define: {
    ...opt.define,
    PAINTINGS: JSON.stringify(images),
  },
  entryPoints: ["src/web.ts"],
  outfile: "web/game.js",
};
const html =
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>画个中国年 · 丹青调色</title><style>*{margin:0}canvas{display:block;touch-action:none;background:#a51e20}</style><canvas aria-label="画个中国年"></canvas>';
writeFileSync(
  "web/index.html",
  html + '<script src="game.js"></script></html>',
);
if (process.argv.includes("--dev")) {
  const ctx = await context(web);
  await ctx.watch();
  await ctx.serve({ servedir: "web", port: 5173, host: "0.0.0.0" });
} else {
  await build(web);
  writeFileSync(
    "web/画个中国年.html",
    html +
      "<script>" +
      readFileSync("web/game.js", "utf8") +
      "</script><!--" +
      readFileSync("web/LICENSE.txt", "utf8") +
      "--></html>",
  );
}
