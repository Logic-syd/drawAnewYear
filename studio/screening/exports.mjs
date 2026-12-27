// Join a real portable download to its original files. The palette is the
// consumer's view. Never fill in missing first choices from secondary dyes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { read, fingerprint } from "../portrait/cache.mjs";
import { root } from "../selection/capture.mjs";

export function exported(dir, n, sources) {
  const name = "run" + n;
  const file = (suffix) => join(dir, name + suffix);
  const metrics = read(file(".json"));
  const { items, counts } = read(file("-screening.json"));
  const page = fingerprint(readFileSync(join(root, "web/丹青工坊.html")));
  assert(
    metrics.portable && metrics.pageHash === page,
    name + " 不同版本或非便携版",
  );
  assert.equal(metrics.works, sources.length);
  assert.equal(items.length, sources.length);
  assert.equal(new Set(sources.map((t) => t.id)).size, sources.length);
  const bySource = new Map(sources.map((t) => [t.file, t.id]));
  assert.equal(bySource.size, sources.length);
  assert.deepEqual(
    new Set(items.map((p) => p.source)),
    new Set(bySource.keys()),
  );
  for (const [state, count] of Object.entries(counts)) {
    assert.equal(items.filter((p) => p.state === state).length, count, state);
    assert.equal(metrics[state], count, state);
  }
  assert.equal(metrics.kept, items.filter((p) => p.selection.keep).length);
  const zip = readFileSync(file("-ready.zip"));
  assert.equal(fingerprint(zip), metrics.readyZip, name + " 推荐包校验失败");
  const data = unzipSync(zip, { filter: (t) => t.name === "palette.json" });
  const palette = JSON.parse(strFromU8(data["palette.json"]));
  assert.equal(palette.length, metrics.ready);
  const picks = new Map(palette.map((t) => [t.source, t]));
  assert.equal(picks.size, palette.length);
  // Browser tests prove *all* swatches including alternatives. Bind each
  // recommended answer to the corresponding colour and prompt as well.
  const strokes = read(join(dir, "strokes-" + (n === 1 ? "0-1" : n) + ".json"));
  const proofs = strokes.results.filter((p) => p.id.startsWith(name + "/"));
  assert(
    proofs.every(
      (p) =>
        p.passed &&
        p.earlyBest < 99 &&
        p.tapCount >= 7 &&
        p.tapCount <= 20 &&
        p.tapScore >= 99,
    ),
  );
  const rows = items.map(({ source, state, selection, color, prompt }) => {
    const id = bySource.get(source);
    const p = picks.get(source);
    assert.equal(!!p, state === "ready", id);
    assert.equal(selection.keep, state !== "skipped", id);
    if (!p)
      return { id, state, keep: selection.keep, reason: selection.reason };
    assert.equal(p.color, color, id);
    assert.equal(p.frame.prompt, prompt, id);
    assert(selection.eligible.includes(p.garment.index));
    const g = p.garment;
    assert(
      !g.excluded &&
        g.owner === g.wearer.id &&
        !g.wearer.disputed &&
        g.wearer.kind === "女子",
    );
    const proof = proofs.find(
      (t) => t.id === name + "/" + id && t.name === prompt && t.color === color,
    );
    assert(proof, id + " 没有匹配实际推荐题的笔数证明");
    return {
      id,
      state,
      keep: true,
      p,
      steps: proof.tapCount,
      score: proof.tapScore,
      early: proof.earlyBest,
    };
  });
  return { n, metrics, rows, proofs: proofs.length };
}
