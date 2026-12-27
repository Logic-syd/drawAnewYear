// Optional, explicitly paid arm. Only requests the missing alternative
// questions, never augments primary scores or changes an issued swatch.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "../selection/capture.mjs";
import { read, fingerprint } from "../portrait/cache.mjs";
import { question, parseVerdict } from "../selection/review.mjs";
import { receipts } from "../selection/receipt.mjs";
import {
  allowance,
  collectTests,
  spent,
  ledger,
} from "../selection/budget.mjs";
import { alternatives } from "./seconds.mjs";
import {
  imagesFor,
  orders,
  series,
  recorded,
  protocol,
  verifyHashList,
  lock,
} from "./protocol.mjs";

const settings = read(join(root, "tests/fabric/second-review.json"));
const dir = new URL("../../tests/fabric/secondary/", import.meta.url);
const saved = (name) => read(new URL(name + ".json", dir));
export function secondaryJobs(originals = imagesFor(1), small = imagesFor(4)) {
  verifyHashList("second");
  lock();
  const rows = orders.map((n) => read(join(series(n), "results.json")).rows);
  const study = alternatives(rows, originals, small);
  const tasks = [];
  for (const n of orders) {
    const inputs = n === 4 ? small : originals;
    const batch = "secondary-" + n;
    const seen = new Set(),
      before = tasks.length;
    for (const pair of study.pairs.filter((p) => p.ok)) {
      const i = inputs.findIndex((t) => t.id === pair.id);
      const row = rows[n - 1][i];
      assert.equal(row.id, pair.id);
      for (const option of pair.rounds[n - 1].parts) {
        const id = pair.id + "-" + option.reference;
        const pick = row.items.find((p) => p.garment.index === option.index);
        assert(pick.usable && pick.primary === option.primary);
        assert.equal(pick.color, option.color);
        assert.deepEqual(pick.sample, option.sample);
        if (pick.primary || seen.has(id)) continue;
        seen.add(id);
        const body = question(inputs[i].src, pick);
        tasks.push({ id, batch, body, validate: parseVerdict });
      }
    }
    assert.equal(tasks.length - before, settings.count[n - 1]);
  }
  assert.equal(
    new Set(tasks.map((q) => q.batch + fingerprint(q.body))).size,
    tasks.length,
  );
  return { study, tasks };
}
export function scoreAlternatives({ study, tasks }, rounds) {
  verifyHashList("second-recordings");
  const check = receipts(saved("ledger"), saved);
  const replies = check.verify(tasks);
  const lookup = new Map(
    tasks.map((q, i) => [q.batch + "/" + q.id, replies[i]]),
  );
  const observed = new Set();
  for (const pair of study.pairs) {
    if (!pair.ok) continue;
    for (const [k, run] of pair.rounds.entries()) {
      for (const part of run.parts) {
        const key =
          "secondary-" + (k + 1) + "/" + pair.id + "-" + part.reference;
        const vote = part.primary
          ? rounds[k].validation.find((v) => v.id === pair.id)
          : lookup.get(key)?.answer;
        assert(vote);
        if (!part.primary) observed.add(key);
        part.review = {
          pass: vote.pass,
          onCloth: vote.onCloth,
          baseColor: vote.baseColor,
          reason: vote.reason,
        };
      }
    }
    const candidate = pair.rounds[2].parts.filter((t) => !t.primary);
    assert.equal(candidate.length, 1, "备选不得重复本轮首选");
    pair.alternate = candidate[0];
    pair.accepted = pair.rounds.every((t) =>
      t.parts.every((p) => p.review.pass),
    );
  }
  assert.equal(observed.size, tasks.length);
  const evidence = check.finish();
  assert(evidence.estimate <= settings.maxExtraUSD);
  return {
    ...study,
    accepted: study.pairs.filter((t) => t.accepted).length,
    observed: observed.size,
    votes: replies.filter((t) => t.answer?.pass).length,
    evidence,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  verifyHashList("recordings");
  verifyHashList("detail-recordings");
  const { tasks } = secondaryJobs();
  const previous =
    spent(ledger()) +
    spent(recorded("ledger")) +
    spent(read(new URL("../closeup/ledger.json", dir)));
  const limit = Math.min(
    settings.maxExtraUSD,
    protocol.budget.stopUSD - previous,
    protocol.budget.limitUSD - previous,
  );
  assert(limit > 0 && limit <= 0.15 && previous + limit <= 5);
  console.log(
    "同画备选",
    tasks.length,
    "条，最多 USD",
    limit,
    "单条预留",
    Math.max(...tasks.map((q) => allowance(q.body))),
  );
  if (process.argv.includes("--collect")) {
    mkdirSync(dir, { recursive: true });
    await collectTests(tasks, {
      limit: tasks.length,
      parallel: 2,
      directory: dir,
      budgetUSD: limit,
      retry: process.argv.includes("--retry"),
    });
  }
}
