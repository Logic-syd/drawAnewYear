// Ship the compiled page, loopback AI service and optional Python backend.
// Use an explicit allow-list. Caches, test art, keys and models stay local.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { zipSync, unzipSync } from "fflate";

const classic = process.argv.includes("--framing09");
const version = classic
  ? "0.9"
  : process.argv.includes("--selection10")
    ? "1.0"
    : process.argv.includes("--fabric11")
      ? "1.1"
      : process.argv.includes("--screening12")
        ? "1.2"
        : "1.3";
const manual = classic
  ? "studio/framing/archive/AI-0.9.md"
  : version === "1.0"
    ? "studio/selection/archive/AI-1.0.md"
    : version === "1.1"
      ? "studio/fabric/archive/AI-1.1.md"
      : "studio/AI.md";
const files = {};
function add(path, dest = path) {
  const bytes = new Uint8Array(
    readFileSync(path === "studio/AI.md" ? manual : path),
  );
  const mode = path.endsWith(".command") ? 0o100755 : 0o100644;
  files[dest] = [
    bytes,
    { os: 3, attrs: mode << 16, level: path.endsWith(".jpg") ? 0 : 6 },
  ];
}
for (const name of ["fflate", "spectral.js", "svgpath"])
  add("node_modules/" + name + "/LICENSE", "licenses/" + name + ".txt");

add("studio/AI.md", "先读我.md");
if (version === "1.3") {
  const intro = readFileSync("studio/screening/web.md", "utf8");
  files["先读我.md"][0] = new TextEncoder().encode(
    intro + "\n\n" + readFileSync(manual, "utf8"),
  );
}
add("assets/mirror.jpg");
add("web/丹青工坊.html");
if (version === "1.2" || version === "1.3")
  for (const name of ["service.mjs", "lowerRequest.mjs", "lower.txt"])
    add("studio/screening/" + name);
for (const file of [
  "AI.md",
  "vision.mjs",
  "roleRequest.mjs",
  "model.txt",
  "roles.txt",
  "people.txt",
  "closeup.txt",
  "garments.txt",
  "start.command",
  "start.ps1",
])
  add("studio/" + file);
for (const file of [
  "README.md",
  "__main__.py",
  "app.py",
  "engine.py",
  "model.py",
  "palette_seed.py",
  "requirements.txt",
  "screen.py",
  "setup_models.py",
  "test_backend.py",
])
  add("backend/" + file);
const content = zipSync(files);
const unpacked = unzipSync(content);
assert.equal(Object.keys(unpacked).length, Object.keys(files).length);
for (const [path, [bytes]] of Object.entries(files))
  assert.deepEqual(unpacked[path], bytes, path);
const html = new TextDecoder().decode(unpacked["web/丹青工坊.html"]);
assert(
  html.includes("丹青工坊 " + version) && html.includes("__DANQING_MODEL__"),
);
assert.equal(
  new TextDecoder().decode(unpacked["studio/model.txt"]).trim(),
  "gpt-6.1-sol",
);
const target = "web/danqing-studio-" + version + "-sol.zip";
writeFileSync(target, content);
console.log(
  target,
  Object.keys(files).length,
  "files",
  content.length,
  "bytes",
);
