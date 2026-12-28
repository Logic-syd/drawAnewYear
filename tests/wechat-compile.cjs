// Optional, local-only second compilation in a separate process. The SDK's
// WebProject supplies offline attributes. No upload key or account is used.
const { readFileSync, writeFileSync } = require("node:fs");
const { resolve, join } = require("node:path");
const { createRequire } = require("node:module");
const assert = require("node:assert/strict");

const [projectPath, output] = process.argv.slice(2);
const read = (file) => readFileSync(join(projectPath, file));
const load = createRequire(
  resolve(__dirname, "../web/season/ci-tool/package.json"),
);
async function compile() {
  const ci = load("miniprogram-ci");
  const source = JSON.parse(read("project.config.json"));
  const game = JSON.parse(read("minigame/game.json"));
  const manifest = JSON.parse(read("wechat-packages.json"));
  const project = new ci.WebProject({ projectPath });
  project.type = "miniGame";
  project.appid = source.appid;
  assert.equal(project.miniprogramRoot, "minigame/");
  const files = await ci.getCompiledResult({
    project,
    setting: { useProjectConfig: true },
    threads: 2,
  });
  const result = JSON.parse(files["game.json"]);
  const groups = result.subPackages ?? result.subpackages;
  assert.equal(result.deviceOrientation, game.deviceOrientation);
  assert.equal(groups.length, game.subpackages.length);
  const bytes = Object.entries(files).map(([name, data]) => [
    name,
    Buffer.byteLength(data),
  ]);
  let main = bytes.reduce((n, [, size]) => n + size, 0);
  assert(main < 20 * 1024 * 1024);
  // T00 is a main-package tutorial, separate from the scored questions.
  const tutorial = "T00.jpg";
  assert(files[tutorial], "主包缺少教学图");
  assert(
    read("minigame/" + tutorial).equals(Buffer.from(files[tutorial])),
    tutorial,
  );
  assert.equal(
    bytes.filter(([p]) => p.endsWith(".jpg") && p !== tutorial).length,
    manifest.count,
  );
  const checked = new Set();
  for (const { name, root } of groups) {
    // The local compiler normalizes "silk01/" to "/silk01/".
    const folder = root.replace(/^\//, "");
    assert.equal(folder, name + "/");
    assert(!checked.has(name));
    checked.add(name);
    assert(files[folder + "game.js"]);
    const pkg = manifest.groups.find((p) => p.name === name);
    for (const id of pkg.ids) {
      const file = folder + id + ".jpg";
      assert(read("minigame/" + file).equals(Buffer.from(files[file])), file);
    }
    const size = bytes
      .filter(([p]) => p.startsWith(folder))
      .reduce((n, [, b]) => n + b, 0);
    assert(size < 2 * 1024 * 1024, name);
    main -= size;
  }
  assert(main > 0 && main < 2 * 1024 * 1024);
  assert(files["game.js"]?.length);
  writeFileSync(output, files["game.js"]);
  console.log(
    "微信本地编译通过，主包",
    main,
    "字节，",
    checked.size,
    "个分包，原画逐一相同",
  );
}
compile().then(
  () => process.exit(0),
  (e) => {
    if (e.code === "MODULE_NOT_FOUND")
      console.error("微信本地编译器需单独安装，见 cloak/SEASON.md。");
    console.error(e);
    process.exit(1);
  },
);
