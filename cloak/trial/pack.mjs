// Private handoff. Never include a live SQLite database, user receipts,
// credentials, unrelated originals, or the Studio's API integration.
import assert from "node:assert/strict";
import { readFileSync as file, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { strToU8, zipSync, unzipSync } from "fflate";
import { season } from "../season.mjs";

const files = {};
const read = (name) => file(name, "utf8");
const destination = "web/season/friends-kit.zip";
const site = "web/season/site/";
function add(name, bytes = file(name)) {
  const data =
    typeof bytes === "string" ? strToU8(bytes) : new Uint8Array(bytes);
  files[name] = [data, { level: name.endsWith(".jpg") ? 0 : 6 }];
}
const pkg = JSON.parse(read("package.json"));
const scripts = [
  "test",
  "season",
  "wechat",
  "test:season",
  "test:friends",
  "test:social",
  "test:wechat",
  "test:posters",
  "audit:friends",
  "season:serve",
  "pack:friends",
];
pkg.scripts = {
  start: "node cloak/trial/server.mjs",
  ...Object.fromEntries(scripts.map((k) => [k, pkg.scripts[k]])),
};
add("package.json", JSON.stringify(pkg, null, 2) + "\n");
add(
  "README.md",
  `# 画个中国年 · 妈妈的新衣 · 好友测试开发包

内含 35 题网页、微信小游戏构建源码、好友同题与每日一色、试玩看板、可选的自愿同步服务和测试。只发布 web/season/site 里的网页和 silk 图片。开发包包含测试答案，留给开发者使用。

- 解压后可直接打开 [试玩页](web/season/site/index.html) 和 [看板](web/season/site/notes.html)。文件版复制回执文字，粘贴到看板导入。
- 在解压目录用 Node.js 24 执行 \`npm start\`，可运行带自愿同步的本机服务。无需安装依赖。[使用与记录说明](cloak/trial/README.md)
- 重新构建可执行 \`npm ci\` 和 \`npm run season\`。随后可运行 \`npm test\`、\`npm run audit:friends\`。有 Chromium 时还可运行 \`npm run test:friends\` 和 \`npm run test:season\`。用 CHROME 指定浏览器可执行文件路径。
- [玩法与技术说明](cloak/SEASON.md)。用于导入新画的工坊与旧版独立工程仍在主项目中，本包面向此批题目的开发和测试。
- 执行 \`npm ci\` 和 \`npm run wechat\`，微信开发者工具选择「小游戏」，导入 \`web/season/wechat/\`。详见[小游戏导入与真机核对](cloak/WECHAT.md)。执行 \`npm run season\` 同时构建网页和小游戏，随后可运行 \`npm run test:wechat\`、\`npm run test:social\`、\`npm run test:posters\`。
`,
);
for (const name of [
  ".gitignore",
  "tsconfig.json",
  "package-lock.json",
  "cloak/season.mjs",
  "cloak/presentation.mjs",
  "cloak/painting-notes.mjs",
  "cloak/season/cards.json",
  "cloak/SEASON.md",
  "cloak/build.mjs",
  "cloak/WECHAT.md",
  "cloak/QR-LICENSE.txt",
  "cloak/wechat.mjs",
  "project.config.json",
  ...["README.md", "notes.html", "panel.html", "server.mjs", "pack.mjs"].map(
    (f) => "cloak/trial/" + f,
  ),
  ...["strokeCheck.mjs", "analyze.ts", "palette.ts", "visibility.ts"].map(
    (f) => "studio/" + f,
  ),
  ...[
    "season.test.mjs",
    "brushRound.test.mjs",
    "playtest.test.mjs",
    "brush-audit.mjs",
    "friends.mjs",
    "social.mjs",
    "festival-driver.mjs",
    "social.test.mjs",
    "wechat-season.mjs",
    "wechat-compile.cjs",
    "posters.mjs",
    "check-qr.py",
    "season.mjs",
    "season-deck.mjs",
    "season-recipes.json",
    "stroke-candidates.json",
  ].map((f) => "tests/" + f),
  site + "index.html",
  site + "notes.html",
])
  add(name);
for (const dir of ["src", "src/trial", "src/festival"]) {
  for (const name of readdirSync(dir).filter((f) =>
    /^[a-zA-Z]+(?:\.d)?\.ts$/.test(f),
  ))
    add(dir + "/" + name);
}
const html = read(site + "index.html");
for (const art of [...season, { id: "T00" }]) {
  const source =
    art.id === "T00" ? "cloak/T00.jpg" : "cloak/season/" + art.id + ".jpg";
  const content = file(source);
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 12);
  const path = "silk/" + art.id + "-" + hash + ".jpg";
  assert(html.includes(path));
  assert(file(site + path).equals(content));
  add(source, content);
  add(site + path, content);
}
const bytes = zipSync({ "mama-35": files });
const check = unzipSync(bytes);
assert.deepEqual(
  Object.keys(check).sort(),
  ["mama-35/", ...Object.keys(files).map((k) => "mama-35/" + k)].sort(),
);
for (const [path, [data]] of Object.entries(files)) {
  assert(Buffer.from(check["mama-35/" + path]).equals(data));
  assert(
    !/(^|\/)\.(env|playtest)|\.sqlite|admin\.txt|private\.config|\.log$/i.test(
      path,
    ),
  );
}
writeFileSync(destination, bytes);
console.log(
  destination,
  Object.keys(files).length,
  "份文件",
  bytes.byteLength,
  "字节",
);
