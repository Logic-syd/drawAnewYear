// Produce one private, offline QA document. Only downscaled artwork and
// review evidence are embedded, never requests, paths, credentials or logs.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { read } from "../portrait/cache.mjs";
import { sources } from "../understanding/inputs.mjs";
import { variants } from "./variants.mjs";
import { fileHash, out, series } from "./capture.mjs";
const local = (resource) =>
  readFileSync(new URL(resource, import.meta.url), "utf8");
const dev = process.argv.includes("--proof");
const result = read(join(out, dev ? "core-check.json" : "acceptance.json"));
const { report, delivery, blind, controls, challenge, budget } = result;
if (!dev) assert(result.passed && report.passed && delivery.passed);
const rows = [1, 2, 3].map((n) => {
  const r = read(join(series(n), "results.json"));
  assert.equal(report.series[n - 1], r.hash);
  assert.equal(fileHash(join(series(n), "candidates.json")), r.hash);
  return r.rows;
});
const compact = (p) =>
  p && {
    color: p.color,
    sample: p.sample,
    focus: p.frame.focus,
    prompt: p.frame.prompt,
    recipe: p.recipe.length,
    score: p.score,
    layer: p.garment.layer,
  };
const pictures = sources("all", true).map(({ id, image, title, size }, i) => {
  const attempts = rows.map((run, j) => {
    const row = run[i],
      pick = row.items.find((p) => p.primary);
    const vote = blind[j].after.list[i],
      prior = blind[j].prior.list[i];
    assert(id === row.id && id === vote.id && id === prior.id);
    return {
      prior: {
        ...compact(row.previous),
        ...row.prior,
        judge: prior.pass,
        reason: prior.reason,
      },
      now: {
        ...compact(pick),
        ...row.selected,
        judge: vote.pass,
        reason: vote.reason,
      },
      issue: row.people.some((p) => p.disputed)
        ? "人物身份复核有冲突"
        : !pick && row.regions.length && row.regions.every((g) => g.excluded)
          ? [...new Set(row.regions.map((g) => g.excluded))].join("、")
          : row.targets
              .filter((t) => t.main && !t.correct)
              .map((t) => t.reason)
              .filter(Boolean)
              .join("、"),
    };
  });
  const targets = rows[0][i].ref.targets
    .filter((p) => p.main)
    .map((p) => p.piece);
  const gain = report.representative.gain.includes(id);
  const failed = attempts
    .map((r, j) => (r.now.representative && r.now.judge ? -1 : j))
    .filter((j) => j >= 0);
  return { id, title, image, size, attempts, targets, gain, failed };
});
let stress;
if (challenge) {
  const cases = variants(true);
  const set = read(join(out, "variants", "results.json"));
  const same = challenge.blind.list.filter((r, i) => cases[i].split === "720");
  stress = {
    stats: challenge.stats,
    limits: read(
      new URL("../../tests/selection/supplement.json", import.meta.url),
    ).compressed,
    delivery: challenge.delivery,
    accepted: same.filter((r) => r.pass).length,
    other: challenge.other.map((r) => ({
      ...r,
      image: cases.find((t) => t.id === r.id).image,
      size: cases.find((t) => t.id === r.id).size,
      pick: compact(
        set.additional.find((t) => t.id === r.id).items.find((p) => p.primary),
      ),
      reason: challenge.blind.list.find((t) => t.id === r.id)?.reason,
      blind: challenge.blind.list.find((t) => t.id === r.id)?.pass,
    })),
    missed: set.compressed.flatMap((r, i) => {
      const p = r.items.find((t) => t.primary),
        v = challenge.blind.list[i];
      if (r.representative && v.pass) return [];
      const targets = pictures[i].targets.join(" 或 ");
      return [
        {
          id: r.id,
          title: r.title,
          size: r.size,
          image: cases[i].image,
          pick: compact(p),
          prompt: p?.frame.prompt,
          targets,
          representative: r.representative,
          reason: v.reason,
          blind: v.pass,
        },
      ];
    }),
  };
}
const final = {
  comparison: result.comparison,
  stability: result.stability,
  protocol: read(
    new URL("../../tests/selection/protocol.json", import.meta.url),
  ),
  pictures,
  summary: report,
  delivery,
  budget,
  controls,
  stress,
  pending: dev,
  reviews: blind.map(({ prior, after }) => ({
    prior: prior.accepted,
    priorCount: prior.answered,
    current: after.accepted,
    answered: after.answered,
  })),
  joint: pictures.filter((r) => !r.failed.length).length,
};
const content = local("report.html")
  .replace("/*STYLE*/", () => local("report.css"))
  .replace("/*CLIENT*/", () =>
    local("report-client.js").replace(/<\/script/gi, "<\\/script"),
  )
  .replace("/*DATA*/", () => JSON.stringify(final).replaceAll("<", "\\u003c"));
const path = join(out, dev ? "proof.html" : "acceptance.html");
writeFileSync(path, content);
console.log(
  path,
  pictures.length,
  "幅",
  Math.ceil(Buffer.byteLength(content) / 1024),
  "KiB",
);
