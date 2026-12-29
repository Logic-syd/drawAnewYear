// Production-like WeChat project. Only explicit runtime files enter the archive.
// No answer keys, browser UI, credentials, Studio code or export receipts.
import { build } from "esbuild";
import assert from "node:assert/strict";
import {
  readFileSync as read,
  writeFileSync as write,
  mkdirSync,
  readdirSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { dirname } from "node:path";
import { zipSync, unzipSync } from "fflate";

const MiB = 1024 * 1024;
const guideLimit = 1.75 * MiB;
const stub = "// Artwork package. Loaded on demand by the main game.\n";
const json = (data) => JSON.stringify(data, null, 2) + "\n";

// Different JPEG sizes move paintings between packages. Remove only redundant
// copies of known paintings in our generated folders, after the new copies exist.
// Leave editor settings, user files and unrecognised folders alone.
function pruneMovedArt(root, lookup) {
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || !/^silk\d{2}$/.test(dir.name)) continue;
    const folder = root + "/" + dir.name + "/";
    const entries = readdirSync(folder, { withFileTypes: true });
    if (
      !entries.some((e) => e.isFile() && e.name === "game.js") ||
      read(folder + "game.js", "utf8") !== stub
    )
      continue;
    for (const entry of entries) {
      const id = /^([A-Z]\d\d)\.jpg$/.exec(entry.name)?.[1];
      if (entry.isFile() && id && lookup[id] && lookup[id] !== dir.name)
        unlinkSync(folder + entry.name);
    }
    if (
      !Object.values(lookup).includes(dir.name) &&
      readdirSync(folder).length === 1
    ) {
      unlinkSync(folder + "game.js");
      rmdirSync(folder);
    }
  }
}
function groups(items) {
  const total = items.reduce((sum, i) => sum + i.bytes.length, 0);
  const sorted = items.slice().sort((a, b) => b.bytes.length - a.bytes.length);
  for (let n = Math.ceil(total / guideLimit); n <= items.length; n++) {
    const bins = Array.from({ length: n }, (_, i) => ({
      name: "silk" + String(i + 1).padStart(2, "0"),
      images: [],
      bytes: 0,
    }));
    for (const item of sorted) {
      const bin = bins.reduce((p, b) => (p.bytes <= b.bytes ? p : b));
      bin.images.push(item);
      bin.bytes += item.bytes.length;
    }
    if (bins.every((b) => b.bytes <= guideLimit)) return bins;
  }
  throw Error("单幅图片过大，请检查题库构建");
}

export async function buildWechat({ dir, source, season, opt, licenses }) {
  assert.equal(season.length, 35);
  const appid = process.env.WECHAT_GAME_APPID || "touristappid";
  if (appid !== "touristappid" && !/^wx[0-9a-f]{16}$/i.test(appid))
    throw Error(
      "请将 WECHAT_GAME_APPID 设为微信小游戏 AppID，或留空使用游客模式",
    );
  const bins = groups(
    season.map(({ id }) => {
      assert.match(id, /^[A-Z]\d\d$/);
      return { id, bytes: read(source + id + ".jpg") };
    }),
  );
  const lookup = Object.fromEntries(
    bins.flatMap((b) => b.images.map((a) => [a.id, b.name])),
  );
  assert.equal(Object.keys(lookup).length, season.length);
  const project = {
    ...JSON.parse(read("project.config.json", "utf8")),
    appid,
    description: "画个中国年 · 妈妈的新衣 · 35 题",
    projectname: "nian-mama-35",
    compileType: "game",
    miniprogramRoot: "minigame/",
    condition: {
      game: {
        list: [
          {
            name: "好友比色 · 同一幅画",
            query: "challenge=M06&mark=989",
            scene: 1007,
          },
        ],
      },
    },
  };
  const game = {
    deviceOrientation: "portrait",
    showStatusBar: false,
    subpackages: bins.map((b) => ({ name: b.name, root: b.name + "/" })),
  };
  const bundle = await build({
    ...opt,
    entryPoints: ["src/festival/wechat.ts"],
    define: { ...opt.define, WX_GROUPS: JSON.stringify(lookup) },
    write: false,
  });
  const js = bundle.outputFiles[0].text;
  assert(
    !/DANQING_API_KEY|sk-proj-|studio\/vision|api\.openai|data:image\/|taps":\[|合成配方|document\.|localStorage\.|navigator\.|wx\.(?:request|uploadFile|login)\(/.test(
      js,
    ),
    "小游戏出现非运行资源或网页依赖",
  );
  const files = {};
  function add(path, data) {
    assert(!files[path]);
    files[path] = [
      Buffer.from(data),
      { level: path.endsWith(".jpg") ? 0 : 6, mtime: new Date(2026, 0, 1) },
    ];
  }
  add("project.config.json", json(project));
  add("minigame/game.json", json(game));
  add("minigame/game.js", js);
  add("minigame/T00.jpg", read("cloak/T00.jpg"));
  add("minigame/LICENSE.txt", licenses);
  const manifest = {
    count: season.length,
    mainBytes: 0,
    totalBytes: 0,
    groups: [],
  };
  for (const bin of bins) {
    const root = "minigame/" + bin.name + "/";
    add(root + "game.js", stub);
    for (const a of bin.images) add(root + a.id + ".jpg", a.bytes);
    const bytes = bin.bytes + Buffer.byteLength(stub);
    assert(bytes < 2 * MiB);
    manifest.groups.push({
      name: bin.name,
      ids: bin.images.map((a) => a.id),
      bytes,
    });
  }
  for (const [name, [bytes]] of Object.entries(files)) {
    if (!name.startsWith("minigame/")) continue;
    manifest.totalBytes += bytes.length;
    if (/^minigame\/[^/]+$/.test(name)) manifest.mainBytes += bytes.length;
  }
  assert(manifest.mainBytes < 2 * MiB && manifest.totalBytes < 20 * MiB);
  add("README.md", read("cloak/WECHAT.md"));
  add("wechat-packages.json", json(manifest));
  const data = zipSync(files),
    check = unzipSync(data);
  assert.deepEqual(Object.keys(check).sort(), Object.keys(files).sort());
  for (const [name, [bytes]] of Object.entries(files)) {
    assert(bytes.equals(check[name]));
    const out = dir + "/wechat/" + name;
    mkdirSync(dirname(out), { recursive: true });
    write(out, bytes);
  }
  pruneMovedArt(dir + "/wechat/minigame", lookup);
  write(dir + "/mama-35-wechat.zip", data);
  write(dir + "/wechat-packages.json", json(manifest));
  console.log(
    "微信小游戏",
    season.length,
    "题，主包",
    manifest.mainBytes,
    "字节，",
    bins.length,
    "个图片分包，共",
    manifest.totalBytes,
    "字节",
  );
}
