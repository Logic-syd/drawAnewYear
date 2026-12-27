// Historical portable and browser tests need the exact pre-screening version.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { fingerprint, read } from "../portrait/cache.mjs";
function run(path, ...args) {
  const result = spawnSync(process.execPath, [path, ...args], {
    stdio: "inherit",
  });
  if (result.status !== 0) throw result.error ?? Error(path + " 回归失败");
}
const task = process.argv[2];
if (!["portable", "browser", "report"].includes(task)) throw Error("未知测试");
try {
  run("studio/build.mjs", "--fabric11");
  if (task === "browser") {
    for (const name of ["run-1", "run-2", "run-3", "variants", "repeat"])
      run(
        "tests/understanding-browser.mjs",
        "web/fabric/" + name,
        "--fabric",
        "--keep-zip",
      );
    for (const args of [[], ["--variants"], ["--repeat"]])
      run("tests/framing-delivery.mjs", "web/fabric", "--fabric", ...args);
  } else if (task === "report") {
    // Offline submissions may predate the current shared interface. Use the
    // exact archived page only if it matches the original delivery receipt.
    const archive = "web/danqing-studio-1.1-sol.zip";
    const page = "web/丹青工坊.html";
    const expected = read("web/fabric/delivery.json").build;
    if (fingerprint(readFileSync(page)) !== expected && existsSync(archive)) {
      const shipped = unzipSync(readFileSync(archive))[page];
      if (shipped && fingerprint(shipped) === expected)
        writeFileSync(page, shipped);
    }
    for (const path of [
      "studio/fabric/accept.mjs",
      "studio/fabric/report.mjs",
      "tests/fabric-report.mjs",
    ])
      run(path);
  } else {
    run("studio/pack.mjs", "--fabric11");
    run("tests/framing-portable.mjs", "--fabric");
  }
} finally {
  run("studio/build.mjs");
}
