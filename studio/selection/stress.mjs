import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { capture, fileHash, frozen, out, root, write } from "./capture.mjs";
import { live } from "./budget.mjs";
import { read } from "../portrait/cache.mjs";
import { variants } from "./variants.mjs";
import { auditRun, inspect } from "./audit.mjs";
import { references } from "../understanding/reference.mjs";
import { analyzeBatch } from "../strokeCheck.mjs";

export const extraDir = join(out, "variants");
export const extraRules = read(join(root, "tests/selection/supplement.json"));

export function stressCapture() {
  frozen("stress");
  const input = variants();
  const result = capture(4, input, {
    scene: read(new URL("variants.json", live)),
    verify: read(new URL("variants-verify.json", live)),
  });
  mkdirSync(extraDir, { recursive: true });
  write(join(extraDir, "candidates.json"), result);
}
export function stressAudit() {
  frozen("stress");
  const input = variants();
  const file = join(extraDir, "candidates.json");
  const run = read(file);
  assert.equal(run.selector, frozen("selector"));
  const colors = [
    ...new Set(run.rows.flatMap((r) => r.items.map((p) => p.color))),
  ];
  const proof = analyzeBatch(colors.map((color) => ({ id: color, color })));
  write(join(extraDir, "strokes.json"), proof);
  const proofs = new Map(proof.results.map((p) => [p.color, p]));
  const { compressed: c, otherPaintings: other } = extraRules;
  const reduced = run.rows.slice(0, c.total);
  assert(
    reduced.every((r) => r.split === "720" && Math.max(...r.size) <= c.size),
  );
  const compressed = auditRun(
    { ...run, rows: reduced },
    input,
    references(),
    proofs,
  );
  const additional = run.rows.slice(c.total).map((r, i) => {
    const s = input[i + c.total];
    assert.equal(s.id, r.id);
    const notes = r.items.flatMap((p) =>
      inspect(s.src, { ...r, persons: [] }, p, proofs.get(p.color)),
    );
    return { ...r, notes };
  });
  const control = additional.filter((s) => s.split === "control"),
    gallery = additional.filter((s) => s.split === "gallery");
  assert.equal(control.length, other.noQuestions);
  assert.equal(gallery.length, other.observations);
  const blockers = [];
  const stats = compressed.stats;
  if (
    stats.first < c.first ||
    stats.representative < c.representative ||
    stats.missing.length > c.maxEmpty
  )
    blockers.push("压缩图回归不足");
  if (control.some((r) => r.error || r.items.some((p) => p.usable)))
    blockers.push("无合适人物的对照画出现题目或请求失败");
  if (stats.unsafe || additional.some((r) => r.notes.length))
    blockers.push("附加测试存在不安全候选");
  const result = {
    version: extraRules.version,
    hash: fileHash(file),
    selector: run.selector,
    stats,
    compressed: compressed.rows,
    additional,
    blockers,
    passed: !blockers.length,
  };
  write(join(extraDir, "results.json"), result);
  console.log("压缩图", stats);
  console.table(
    additional.map((r) => ({
      id: r.id,
      title: r.title,
      people: r.people.length,
      primary: r.items.find((p) => p.primary)?.frame.prompt,
      usable: r.items.filter((p) => p.usable).length,
      error: r.error,
      notes: r.notes.join(" "),
    })),
  );
  if (blockers.length) {
    console.error(blockers.join("、"));
    process.exitCode = 1;
  }
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  if (!process.argv.includes("--audit-only")) stressCapture();
  if (!process.argv.includes("--capture-only")) stressAudit();
}
