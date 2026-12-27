// Compare the actual studio download with paid visual observations. Pure
// replay: only the supplied ZIP and pinned local recordings can be read.
// A changed cue, crop, circle or swatch needs a new, independent judgement.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { checkChallenge } from "./challenge.mjs";
import { checkDirect } from "./direct.mjs";
import { changeLayer } from "./layers.mjs";
import { exported } from "./exports.mjs";
import { fixture, mode, restoreTen, rounds, finalRounds } from "./ten.mjs";
import { reviewResult, reviewTasks } from "./ten-review.mjs";
import { root, write } from "../selection/capture.mjs";
import { samePoint } from "./rescale.mjs";
import { distanceOutside } from "./point-distance.mjs";
import { matchLocation } from "./ten-grade.mjs";
import { contains } from "../portrait/checks.mjs";

assert(process.argv[2], "请提供新增十幅原图 ZIP");
const dir = join(root, "web/screening/ten");
const records = fixture("reviews");
const { sources } = fixture("images");
assert.deepEqual(Object.keys(records).map(Number), rounds);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const changes = [];
const results = [];
try {
  const restore = await restoreTen(browser, process.argv[2]);
  checkChallenge(restore, dir);
  checkDirect(restore, dir);
  // One observation per resolution. Repeated recognitions do not add
  // samples to this control, which sends no request to a vision model.
  const inputs = {};
  for (const n of rounds) inputs[mode(n)] ??= restore(n).images;
  assert.equal(Object.keys(inputs).length, 5);
  const control = samePoint(exported(dir, rounds[0], sources).rows, inputs);
  write(join(dir, "resample.json"), control);
  for (const n of rounds) {
    const input = restore(n);
    const { images } = input;
    changes.push(changeLayer(n, input));
    const { rows } = exported(dir, n, sources);
    const selected = rows.filter((t) => t.p);
    assert.deepEqual(
      new Set(Object.keys(records[n])),
      new Set(selected.map((t) => t.id)),
      String(n),
    );
    const entries = [];
    for (const { id, p } of selected) {
      const { src } = images.find((t) => t.id === id);
      const tasks = reviewTasks(src, p),
        record = records[n][id];
      const spot = reviewResult(tasks.spot, record.spot, src, p);
      const color = reviewResult(tasks.color, record.color, src, p);
      const point = p.sample.map(
        (v, i) => (1000 * (v + 0.5)) / (i ? src.height : src.width),
      );
      const g = p.garment;
      const here = (coord) =>
        coord && matchLocation(id, g.wearer.face, g.label, p.color, coord);
      const piece = here(point);
      assert(contains(g.polygons, ...point), id + " 取样点离开了题干衣物");
      assert(piece, id + " 与独立复核区不符");
      // The reference regions cover selected cloth, not the whole sleeve
      // or skirt. Keep this descriptive cross-check separate from the
      // model's own outline and from the marked-colour verdict.
      entries.push({
        n,
        mode: mode(n),
        id,
        cue: p.frame.prompt,
        piece,
        match: spot.hit,
        outsidePixels: spot.hit
          ? 0
          : distanceOutside(spot.coord, g.polygons, src),
        reference: here(spot.coord) === piece,
        coord: spot.coord,
        where: spot.answer.where,
        ...color.answer,
      });
    }
    const ok = (k) => entries.filter((t) => t[k]).length;
    console.log(
      n,
      "首选",
      entries.length,
      "无圈指中",
      ok("match"),
      "圈心与底色",
      ok("pass"),
    );
    results.push(...entries);
  }
} finally {
  await browser.close();
}
const summary = Object.fromEntries(
  ["match", "reference", "onCloth", "baseColor", "pass"].map((k) => [
    k,
    results.filter((x) => x[k]).length,
  ]),
);
const total = results.length;
write(join(dir, "review.json"), { total, summary, results });
console.log("十幅重复识别，各项命中", summary, "分母", total);
write(join(dir, "layers.json"), changes);
console.log(
  "交换衣层称呼后仍选中同一件衣服",
  changes.filter((t) => t.passed).length,
  "/",
  changes.length,
);
assert.deepEqual(
  changes.filter((t) => !t.passed),
  [],
  "对换上衣层名后选错衣物",
);
const missed = results.filter((t) => !t.match || !t.pass);
for (const t of missed)
  console.log(t.n, t.id, t.cue, t.match ? t.reason : t.where);
assert(total > 0);
for (const k of ["match", "pass"])
  assert(summary[k] / total >= 0.9, k + " 独立复核不足九成");
const additional = results.filter((t) => finalRounds.includes(t.n));
assert(additional.length > 0);
for (const k of ["match", "pass"])
  assert(
    additional.filter((t) => t[k]).length >= 0.9 * additional.length,
    "末组复测 " + k + " 不足九成",
  );
const first = results.filter((t) => t.n === rounds[0]);
assert(
  first.length === 8 && first.every((t) => t.match && t.pass),
  "首批实际交付题还需复核",
);
