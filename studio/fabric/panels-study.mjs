// Separate, post-hoc measurement on already examined examples. The
// underlying selections, verdicts and original scores stay untouched.
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { read } from "../portrait/cache.mjs";
import {
  imagesFor,
  out,
  primary,
  series,
  verifyHashList,
} from "./protocol.mjs";
import { corroborate } from "./panels.mjs";

const settings = read(
  new URL("../../tests/fabric/panels-protocol.json", import.meta.url),
);
function counts(held) {
  const hits = held.filter((t) => t.check.pass && t.right);
  const dense = held.filter((t) => t.check.patterned);
  return {
    held: held.length,
    dense: dense.length,
    possible: dense.filter((t) => t.right).length,
    found: hits.length,
    sources: new Set(hits.map((t) => t.id)).size,
    mistakes: held.filter((t) => t.check.pass && !t.right).length,
  };
}
export function panelsStudy(rounds, originals, compressed, extra) {
  const hash = verifyHashList("panels");
  const all = [];
  for (const { n, validation } of rounds) {
    const inputs = n === 5 ? extra : n === 4 ? compressed : originals;
    const rows = read(join(series(n), "results.json")).rows;
    assert.equal(validation.length, rows.length);
    for (const [i, row] of rows.entries()) {
      const input = inputs[i],
        p = primary(row);
      assert(input.id === row.id && row.id === validation[i].id);
      const check =
        p && !row.ready
          ? corroborate(input.src, row.regions, p, settings.circle)
          : null;
      const right = row.representative && validation[i].pass;
      all.push({
        key: n + "-" + row.id,
        id: row.id,
        n,
        people: row.ref.people.length,
        precheck: row.representative,
        ready: row.ready,
        answer: !!p,
        right,
        check,
      });
    }
  }
  const first = all.filter((t) => t.n < 5),
    held = all.filter((t) => t.check);
  const main = counts(held.filter((t) => t.n < 5)),
    fresh = counts(held.filter((t) => t.n === 5));
  const limits = settings.minimums;
  const worthFollowing =
    main.found >= main.possible * limits.recovery &&
    main.sources >= limits.sources &&
    main.mistakes + fresh.mistakes <= limits.errors;
  const groups = [1, 2, 3].map((people) => {
    const items = first.filter((t) => Math.min(t.people, 3) === people);
    return {
      people,
      works: new Set(items.map((t) => t.id)).size,
      all: items.length,
      correct: items.filter((t) => t.precheck).length,
      ready: items.filter((t) => t.ready).length,
      both: items.filter((t) => t.right).length,
    };
  });
  assert.equal(
    groups.reduce((a, b) => a + b.all, 0),
    first.length,
  );
  return {
    hash,
    main,
    fresh,
    groups,
    worthFollowing,
    items: held.map(({ key, check, right }) => ({ key, ...check, right })),
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const q = panelsStudy(
    read(join(out, "acceptance.json")).series,
    imagesFor(1),
    imagesFor(4),
    imagesFor(5),
  );
  console.log(q.main, q.fresh, "留作下一轮候选", q.worthFollowing);
  console.log(q.groups);
  for (const t of q.items.filter((t) => t.patterned))
    console.log(t.key, t.right, t.pass, t.why, t.whole, t.first?.fraction);
}
