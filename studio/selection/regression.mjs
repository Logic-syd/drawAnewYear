// Isolate the historical studio in time, not in the live test site.
// Restore the current page even after an assertion or a failed browser run.
import { spawnSync } from "node:child_process";
function run(path, ...args) {
  const result = spawnSync(process.execPath, [path, ...args], {
    stdio: "inherit",
  });
  if (result.status !== 0) throw result.error ?? Error(path + " 回归失败");
}
const task = process.argv[2];
if (!["browser", "stress", "portable", "report"].includes(task))
  throw Error("未知测试");
try {
  run("studio/build.mjs", "--selection10");
  if (task === "browser" || task === "stress") {
    const stress = task === "stress";
    for (const dir of stress ? ["variants"] : ["run-1", "run-2", "run-3"])
      run(
        "tests/understanding-browser.mjs",
        "web/selection/" + dir,
        "--selection",
        "--keep-zip",
      );
    run(
      "tests/framing-delivery.mjs",
      "web/selection",
      "--selection",
      ...(stress ? ["--variants"] : []),
    );
  } else if (task === "portable") {
    run("studio/pack.mjs", "--selection10");
    run("tests/framing-portable.mjs", "--selection");
  } else {
    for (const file of [
      "studio/selection/accept.mjs",
      "studio/selection/report.mjs",
      "tests/selection-report.mjs",
      "studio/selection/shortlist.mjs",
      "tests/selection-deck.mjs",
    ])
      run(file);
  }
} finally {
  run("studio/build.mjs");
}
