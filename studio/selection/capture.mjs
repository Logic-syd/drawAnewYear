// Deliberately separate prediction from scoring. No labels are loaded by
// this module. Each series starts with the exact request made by the studio.
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import {
  read,
  lookup,
  fingerprint,
  model,
  usageSummary,
} from "../portrait/cache.mjs";
import { sources } from "../understanding/inputs.mjs";
import { paths } from "../understanding/records.mjs";
import { predict } from "../understanding/predict.mjs";
import { prepareFrames } from "../autoFrame.ts";
import { curate, lead } from "../curate.ts";
import { usableDye } from "../palette.ts";
import { live } from "./budget.mjs";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const out = join(root, "web", "selection");
export const series = (n) => join(out, "run-" + n);
export const fileHash = (path) => fingerprint(readFileSync(path));
export const write = (path, obj) =>
  writeFileSync(path, JSON.stringify(obj, null, 2) + "\n");
export function frozen(name) {
  const files = readFileSync(
    join(root, "tests/selection/" + name + ".sha256"),
    "utf8",
  )
    .trim()
    .split(/\r?\n/);
  const hashes = new Map();
  for (const entry of files) {
    const [sha, path] = entry.split("  ");
    assert(path && !hashes.has(path));
    const actual = fingerprint(
      readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n"),
    );
    assert.equal(actual, sha, "已封存的材料有变动 " + path);
    hashes.set(path, actual);
  }
  return fingerprint(JSON.stringify([...hashes.entries()]));
}
export function recordings(n) {
  assert([1, 2, 3].includes(n));
  if (n === 3)
    return {
      scene: read(new URL("scene.json", live)),
      verify: read(new URL("verify.json", live)),
    };
  const files = paths(n === 2);
  return {
    scene: read(files.initial),
    verify: { ...read(files.verification), ...read(files.roles) },
  };
}
export function capture(n, images, record = recordings(n)) {
  const selector = frozen("selector");
  const calls = { scene: [], role: [], zoom: [] };
  const rows = images.map((s) => {
    const { id, file, title, size, split } = s;
    const response = lookup(record.scene, s.body);
    const prediction = predict(s, response, record.verify);
    assert(!prediction.error, id + " " + prediction.error);
    calls.scene.push(response);
    const {
      people,
      regions,
      verification,
      items: old,
      primary: previous,
      usage,
    } = prediction;
    if (usage) calls[verification?.roles ? "role" : "zoom"].push({ usage });
    const scene = { people, regions };
    const folder = id;
    const base = prepareFrames(size, scene, old, folder);
    const { frames, swatches } = curate(s.src, scene, base.frames, folder);
    const first = lead(swatches);
    const items = swatches.map((p) => ({
      ...p,
      primary: p === first,
      usable: usableDye(p),
    }));
    return {
      id,
      title,
      file,
      size,
      split,
      people,
      regions,
      verification,
      frames,
      items,
      primary: first?.garment.index,
      previous: base.swatches.find((p) => p.garment.index === previous),
      originalSamples: base.frames.map(
        (f) => old.find((q) => q.garment.index === f.index)?.sample ?? null,
      ),
    };
  });
  const usage = Object.fromEntries(
    Object.entries(calls).map(([k, v]) => [k, usageSummary(v)]),
  );
  console.log(
    "录制回放",
    n,
    rows.length,
    "幅",
    rows.filter((q) => q.primary !== undefined).length,
    "道首选",
  );
  return {
    version: "1.0",
    model,
    selector,
    run: n,
    repeat: n === 2,
    split: "all",
    usage,
    rows,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const selected =
    process.argv.length > 2 ? process.argv.slice(2).map(Number) : [1, 2, 3];
  const images = sources("all");
  for (const n of selected) {
    const result = capture(n, images);
    mkdirSync(series(n), { recursive: true });
    write(join(series(n), "candidates.json"), result);
  }
}
