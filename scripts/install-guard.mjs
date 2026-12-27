import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

function install() {
  const config = spawnSync("git", ["config", "--get", "core.hooksPath"]);
  if (config.status === 0)
    throw Error("已自定义 core.hooksPath，请手动整合 scripts/pre-push。");
  if (config.status !== 1) throw Error("无法读取 Git 钩子配置，已停止安装。");

  const hooks = execFileSync(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-path", "hooks"],
    { encoding: "utf8" },
  ).trimEnd();
  mkdirSync(hooks, { recursive: true });
  if (!lstatSync(hooks).isDirectory())
    throw Error("钩子目录是链接，已停止安装。");

  const file = join(hooks, "pre-push");
  const guard = readFileSync(new URL("./pre-push", import.meta.url));
  try {
    writeFileSync(file, guard, { flag: "wx", mode: 0o755 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (!lstatSync(file).isFile() || !readFileSync(file).equals(guard))
      throw Error("已有自定义 pre-push，未覆盖。请手动整合 scripts/pre-push。");
  }
  const mode = lstatSync(file).mode;
  if (!(mode & 0o100)) chmodSync(file, (mode & 0o777) | 0o100);
  console.log("当前仓库的 main 和 pre 已启用本地推送保护。");
}

try {
  install();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
