// Check the recorded DELIVERED outputs of the independent, cold browser
// trials. Do not mix them with the 28 replay runs, or grade future pages
// using the selections from this release.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fixture, mode, rounds } from "./ten.mjs";
import { fingerprint, model } from "../portrait/cache.mjs";
import { checkPick } from "../portrait/checks.mjs";
import { grade } from "./ten-grade.mjs";
import { root, write } from "../selection/capture.mjs";
import { reviewResult, reviewTasks } from "./ten-review.mjs";

export function checkDirect(restore, dir) {
  const { config, captures } = fixture("direct");
  const { sources } = fixture("images");
  const page = readFileSync(join(root, "web/丹青工坊.html"));
  assert.equal(config.page, fingerprint(page), "实际联调凭证属于另一版页面");
  assert.equal(config.model, model);
  // Three clean originals are mandatory. Additional resolution probes,
  // when affordable, are logged in their predeclared order.
  assert(config.methods.length >= 3 && config.methods.length <= 5);
  assert.deepEqual(
    config.methods,
    ["base", "base", "base", "small", "medium"].slice(0, config.methods.length),
  );
  assert.deepEqual(
    captures.map((t) => t.mode),
    config.methods,
  );
  const trials = captures.map((entry, i) => {
    const n = rounds.find((r) => mode(r) === entry.mode);
    const images = restore(n).images;
    assert.deepEqual(
      entry.sourceRequests.slice().sort(),
      images.map((t) => fingerprint(t.body)).sort(),
    );
    assert(
      entry.requests >= images.length && entry.requests <= images.length * 3,
    );
    assert.equal(entry.reused, i === 0 ? images.length : 0);
    const rows = new Map(entry.questions.map((t) => [t.id, t]));
    assert.equal(rows.size, entry.questions.length);
    assert([...rows.keys()].every((id) => images.some((t) => t.id === id)));
    const marks = images.map(({ src, id }) => {
      const row = rows.get(id);
      if (!row) return grade(n, { id });
      const { p, proof, review } = row;
      assert.equal(p.source, sources.find((t) => t.id === id).file);
      assert.equal(proof.id, id);
      assert.equal(proof.name, p.frame.prompt);
      assert.equal(p.garment.wearer.kind, "女子");
      assert(!p.garment.excluded && !p.garment.wearer.disputed);
      assert.equal(p.garment.owner, p.garment.wearer.id);
      assert.deepEqual(checkPick(src, p, proof), [], id);
      assert(
        proof.tapCount >= 7 &&
          proof.tapCount <= 20 &&
          proof.tapScore >= 99 &&
          proof.earlyBest < 99,
      );
      const tasks = reviewTasks(src, p);
      const spot = reviewResult(tasks.spot, review.spot, src, p);
      const color = reviewResult(tasks.color, review.color, src, p);
      return {
        ...grade(n, row),
        match: spot.hit,
        pass: color.hit,
        coord: spot.coord,
        where: spot.answer.where,
        reason: color.answer.reason,
      };
    });
    const ids = (state) =>
      marks.filter((t) => t.status === state).map((t) => t.id);
    return {
      i,
      mode: entry.mode,
      requests: entry.requests,
      ready: rows.size,
      hits: ids("hit").length,
      wrong: ids("wrong"),
      misses: ids("miss"),
      marks,
    };
  });
  const selected = trials.flatMap((t) =>
    t.marks.filter((m) => m.match !== undefined),
  );
  const count = (key) => selected.filter((m) => m[key]).length;
  const total = selected.length;
  const result = { trials, total, match: count("match"), pass: count("pass") };
  write(join(dir, "direct.json"), result);
  for (const t of trials) {
    console.log(
      "实机",
      t.i + 1,
      t.mode,
      t.hits,
      "/8",
      "漏选",
      t.misses,
      "错选",
      t.wrong,
    );
    assert.deepEqual(t.wrong, []);
    assert(t.hits >= 7 && t.hits === t.ready);
  }
  assert(trials.slice(0, 3).reduce((a, t) => a + t.hits, 0) >= 22);
  for (const key of ["match", "pass"])
    assert(result[key] >= 0.9 * total, "独立实机复核不足九成 " + key);
  console.log(
    "实机题面",
    total,
    "无圈指中",
    result.match,
    "圈心与底色",
    result.pass,
  );
  return result;
}
