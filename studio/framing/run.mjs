import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { read, dataDir } from "../portrait/cache.mjs";
import { references } from "../understanding/reference.mjs";
import { evaluate } from "../understanding/audit.mjs";
import { sources } from "../understanding/inputs.mjs";
import { checkInputs, compare, regressions } from "./audit.mjs";
import { propose } from "./propose.mjs";
import { blindScore, makeTrials, forms, jointScore } from "./blind.mjs";
import { protocol } from "./metrics.mjs";
import { verifyRecords } from "./records.mjs";
import { render } from "./deck.mjs";

const { values } = parseArgs({
  options: {
    replay: { type: "boolean" },
    deck: { type: "boolean" },
    out: { type: "string" },
    answers: { type: "string" },
  },
});
const release = fileURLToPath(new URL("../../tests/framing/", import.meta.url));
const dir = resolve(
  values.out ?? (values.answers ? "web/framing-diagnostic" : "web/framing"),
);
const answers = resolve(values.answers ?? release);
verifyRecords();
const rounds = [false, true].map((repeat) =>
  values.replay
    ? evaluate({ repeat, full: true }).result
    : read(
        repeat
          ? "web/understanding-repeat/results.json"
          : "web/understanding/results.json",
      ),
);
const base = checkInputs(rounds);
const before = compare(rounds),
  after = compare(rounds, propose);
const losses = regressions(before, after);
const refs = references();
const images = new Map(
  [
    ...read(new URL("sources.json", dataDir)),
    ...read(new URL("../understanding/sources.json", dataDir)),
  ].map((s) => [s.id, s]),
);
const tests = makeTrials(after, images);
const decks = forms(tests);
if (values.deck) {
  const inputs = new Map(sources("all", true).map((s) => [s.id, s]));
  await render(tests, inputs, join(dir, "questions"));
}
const stale = [];
const votes = decks.map((form, i) => {
  const path = join(answers, "answer" + (i + 1) + ".json");
  if (!existsSync(path)) return null;
  const vote = read(path);
  if (form.deck === vote.deck) return vote;
  stale.push(i + 1);
  return null;
});
const blind = blindScore(tests, votes, refs);
const joint = jointScore(after, blind);
const bothFailed = base.detail
  .filter((d) => !d.stable || joint.failed.includes(d.id))
  .map((d) => d.id);
const combined = {
  count: base.detail.length - bothFailed.length,
  total: base.detail.length,
  failed: bothFailed,
};
const blockers = [...after.blockers];
if (combined.count < protocol.minimums.paintings)
  blockers.push("同时通过 0.8 整幅理解和取景的画作不足");
if (!joint.pass) blockers.push("主衣物取景与独立指认联合未达标");
if (values.answers) blockers.push("自定义诊断不计入正式验收");
if (losses.length) blockers.push("原先通过的主取景退步 " + losses.join("、"));
if (stale.length)
  blockers.push("题面已变更，旧指认记录作废 " + stale.join("、"));
if (!blind.pass)
  blockers.push(
    blind.missing ? "独立指认缺答 " + blind.missing + " 次" : "独立指认未达标",
  );
const output = {
  version: protocol.version,
  passed: !blockers.length,
  blockers,
  upstream: base.groups.all.full,
  before,
  after,
  losses,
  blind,
  joint,
  combined,
  deckHashes: decks.map((f) => f.deck),
};
mkdirSync(dir, { recursive: true });
// End-to-end replay must use these exact inputs, including on a fresh checkout.
if (values.replay && output.passed) {
  for (const [k, r] of rounds.entries()) {
    const folder = join(dir, "run-" + (k + 1));
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "results.json"),
      JSON.stringify(r, null, 2) + "\n",
    );
  }
}
writeFileSync(
  join(dir, "results.json"),
  JSON.stringify(output, null, 2) + "\n",
);
console.table(
  Object.fromEntries(
    Object.keys(after.counts).map((k) => [
      k,
      {
        old: before.counts[k].count,
        ...after.counts[k],
      },
    ]),
  ),
);
console.log(
  "白圈和配方",
  after.markers,
  "独立指认",
  blind.stats,
  "缺答",
  blind.missing,
);
console.log(
  "未通过几何",
  after.pairs.filter((p) => p.some((r) => !r.pass)).map(([r]) => r.id),
);
console.log(
  "未通过指认",
  blind.pairs.filter((p) => p.some((t) => !t.pass)).map(([t]) => t.key),
);
console.log("联合", joint.counts, "失败", joint.failed);
console.log("同时通过 0.8 整幅理解和取景", combined);
console.log(output.passed ? "内部取景验收通过" : blockers.join("、"));
process.exitCode = output.passed ? 0 : 1;
