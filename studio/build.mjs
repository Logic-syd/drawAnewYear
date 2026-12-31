import { build } from "esbuild";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync as read, writeFileSync, mkdirSync } from "node:fs";
const version = process.argv.includes("--framing09")
  ? "0.9"
  : process.argv.includes("--selection10")
    ? "1.0"
    : process.argv.includes("--fabric11")
      ? "1.1"
      : process.argv.includes("--screening12")
        ? "1.2"
        : "1.3";
const screening = version === "1.2" || version === "1.3";
const fabric = version === "1.1" || screening;
// frameAssets and its original sampler are fingerprinted for the 1.0
// replay. Swap only that worker dependency. The 1.1 selector still calls
// the original 1.0 proposer before examining the proposed pixels locally.
const sampler = (screen) => ({
  name: "studio-sampler",
  setup(builder) {
    // 1.2 intercepts the two worker stages only. The screening adapter
    // calls the unmodified recogniser and reuses the 1.1 fabric selector.
    if (screen)
      builder.onResolve(
        { filter: /^\.\/(clothing|garmentDyes)\.ts$/ },
        ({ importer }) => {
          if (importer === resolve("studio/worker.ts"))
            return { path: resolve("studio/screening/adapter.ts") };
        },
      );
    if (screen)
      builder.onResolve({ filter: /^\.\/transport\.ts$/ }, ({ importer }) => {
        if (importer === resolve("studio/fabric/inject.ts"))
          return { path: resolve("studio/screening/transport.ts") };
      });
    builder.onResolve({ filter: /^\.\/curate\.ts$/ }, ({ importer }) => {
      if (importer === resolve("studio/frameAssets.ts"))
        return {
          path: resolve(
            !screen
              ? "studio/fabric/select.ts"
              : version === "1.3"
                ? "studio/screening/web.ts"
                : "studio/screening/adapter.ts",
          ),
        };
    });
  },
});
const bundle = async (name, define = {}, screen = screening) =>
  (
    await build({
      entryPoints: ["studio/" + name + ".ts"],
      bundle: true,
      write: false,
      minify: true,
      target: "es2021",
      define,
      inject:
        fabric && name === "analysisWorker"
          ? [resolve("studio/fabric/inject.ts")]
          : [],
      plugins: fabric && name === "analysisWorker" ? [sampler(screen)] : [],
    })
  ).outputFiles[0].text;
const worker = await bundle("analysisWorker");
// Deliberately key the cache by the same recogniser, not local screening
// policy. Transport additionally verifies each exact request including JPEG.
const recognitionWorker = screening
  ? await bundle("analysisWorker", {}, false)
  : worker;
const revision = createHash("sha256").update(recognitionWorker);
for (const file of [
  "vision.mjs",
  "people.txt",
  "roles.txt",
  "roleRequest.mjs",
  "closeup.txt",
])
  revision.update(read("studio/" + file));
const demos = ["mirror", "art/bunian", "art/guoguo", "art/yeyan"].map(
  (id, i) => [
    ["裘装对镜", "步辇图", "虢国夫人游春图", "韩熙载夜宴图"][i] + ".jpg",
    read("assets/" + id + ".jpg").toString("base64"),
  ],
);
const code = await bundle("main", {
  STUDIO_VERSION: JSON.stringify(version),
  ALBUM_STYLES: JSON.stringify(
    fabric ? read("studio/fabric/album.css", "utf8") : "",
  ),
  RECOGNITION_VERSION: JSON.stringify(revision.digest("hex")),
  WORKER: JSON.stringify(worker),
  DEMOS: JSON.stringify(demos),
});
mkdirSync("web", { recursive: true });
const licenses = [
  "node_modules/spectral.js/LICENSE",
  "node_modules/fflate/LICENSE",
]
  .map((p) => read(p, "utf8"))
  .join("\n");
writeFileSync(
  "web/丹青工坊.html",
  read("studio/index.html", "utf8")
    .replaceAll("__VERSION__", version)
    .replace(
      "最多追加一次复核。",
      screening
        ? "人物最多复核一次。斜倚人物的下装可能另发一张局部图，核对是裤装还是长裙。"
        : "最多追加一次复核。",
    )
    .replace("__METHOD__", screening ? "先筛画再出题" : "自动取景出题")
    .replace("__POLICY__", screening ? "跳过的画只留识别记录，不出题。" : "")
    .replace(
      "<!--app-->",
      () =>
        "<script>" +
        code.replace(/<\/script/gi, "<\\/script") +
        "</script><!--" +
        licenses +
        "-->",
    ),
);
