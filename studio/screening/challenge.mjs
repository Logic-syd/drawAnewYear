// Preserve five cold-start imports from before the group review was added.
// Re-export their *same* observations and score only the first choices.
// A passing replay does not change the score of the original import.
import assert from "node:assert/strict";
import { join } from "node:path";
import { exported } from "./exports.mjs";
import { challengeRounds, fixture, mode } from "./ten.mjs";
import { grade } from "./ten-grade.mjs";
import { reviewResult, reviewTasks } from "./ten-review.mjs";
import { checkPick } from "../portrait/checks.mjs";
import { fingerprint, model } from "../portrait/cache.mjs";
import { write } from "../selection/capture.mjs";
export function checkChallenge(restore, dir) {
  const { config, captures } = fixture("challenge");
  assert.equal(config.model, model);
  assert.deepEqual(config.methods, challengeRounds.map(mode));
  assert.equal(captures.length, challengeRounds.length);
  const { sources } = fixture("images");
  const trials = challengeRounds.map((n, i) => {
    const { images, responses } = restore(n);
    const before = captures[i];
    const signatures = images.map((t) => fingerprint(t.body)).sort();
    assert.deepEqual(signatures, Object.keys(responses.scene).sort());
    assert.deepEqual(signatures, before.sourceRequests.slice().sort());
    assert.equal(before.mode, mode(n));
    const previous = new Map(before.questions.map((q) => [q.id, q]));
    const { metrics, rows } = exported(dir, n, sources);
    assert.notEqual(metrics.pageHash, config.page);
    const prior = [];
    const after = [];
    for (const { id, src } of images) {
      const original = previous.get(id);
      const row = rows.find((t) => t.id === id);
      prior.push(grade(n, original ?? { id }));
      const mark = grade(n, row);
      if (original)
        assert.deepEqual(checkPick(src, original.p, original.proof), [], id);
      if (row.p) {
        assert(original, id + " 需要新题的独立复核");
        // Require identical visual content before reading the old votes.
        const task = reviewTasks(src, row.p);
        const { review } = original;
        const spot = reviewResult(task.spot, review.spot, src, row.p);
        const color = reviewResult(task.color, review.color, src, row.p);
        assert.equal(row.p.color, original.p.color);
        assert.deepEqual(row.p.sample, original.p.sample);
        assert.deepEqual(row.p.recipe, original.p.recipe);
        Object.assign(mark, { match: spot.hit, pass: color.hit });
      }
      after.push(mark);
    }
    const count = (items) => {
      const list = (key) =>
        items.filter((t) => t.status === key).map((t) => t.id);
      return {
        hits: list("hit").length,
        misses: list("miss"),
        wrong: list("wrong"),
        marks: items,
      };
    };
    return {
      i,
      n,
      mode: mode(n),
      ready: metrics.ready,
      before: count(prior),
      after: count(after),
    };
  });
  const selected = trials.flatMap((t) =>
    t.after.marks.filter((m) => m.match !== undefined),
  );
  const count = (k) => selected.filter((t) => t[k]).length;
  const summary = {
    trials,
    total: selected.length,
    match: count("match"),
    pass: count("pass"),
  };
  write(join(dir, "challenge.json"), summary);
  assert(trials[2].before.wrong.includes("N02"), "未复现多人角色误收");
  for (const t of trials) {
    console.log(
      "多人复核前后",
      t.i + 1,
      t.before.hits,
      t.before.wrong,
      "→",
      t.after.hits,
      t.after.wrong,
    );
    assert.deepEqual(t.after.wrong, []);
    assert(t.after.hits === t.ready && t.ready >= 7);
  }
  assert(trials.slice(0, 3).reduce((a, t) => a + t.after.hits, 0) >= 22);
  assert(
    summary.match >= summary.total * 0.9 && summary.pass >= summary.total * 0.9,
  );
  return summary;
}
