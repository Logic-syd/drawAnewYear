import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { fingerprint } from "../studio/portrait/cache.mjs";
import {
  collectAll,
  restoredIds,
  replaySaves,
  verifiedEntries,
} from "../studio/screening/candidate.mjs";
import { retention } from "../studio/screening/retention.mjs";
import { mix, pigments } from "../src/core.ts";

test("题包允许重新压缩，拒绝更换色值、题图、增加或遗漏文件", () => {
  const sample = {
    "palette.json": strToU8('["#ABCDEF"]'),
    "a/x.png": new Uint8Array([10, 20, 30]),
  };
  const manifest = Object.fromEntries(
    Object.entries(sample).map(([k, b]) => [
      k,
      { sha256: fingerprint(b), bytes: b.length },
    ]),
  );
  // fflate uses a null-prototype dictionary for archive members.
  const check = (files, level = 0) => ({
    ...verifiedEntries(zipSync(files, { level }), manifest),
  });
  assert.deepEqual(check(sample), sample);
  assert.deepEqual(
    check(Object.fromEntries(Object.entries(sample).reverse()), 6),
    sample,
  );
  assert.throws(
    () => check({ ...sample, "palette.json": strToU8('["#ABCDEC"]') }),
    /已更改/,
  );
  assert.throws(
    () => check({ ...sample, "a/x.png": new Uint8Array([10, 20, 31]) }),
    /已更改/,
  );
  assert.throws(() => check({ ...sample, extra: new Uint8Array() }), /未登记/);
  assert.throws(
    () => check({ "palette.json": sample["palette.json"] }),
    /内容缺失/,
  );
});

test("改色后旧配方即使仍达收藏线，原评分不同也不能直接读档", () => {
  const recipe = [0, ...Array(11).fill(1), ...Array(8).fill(5)];
  const mixed = mix(recipe);
  const p = {
    garment: {
      label: "外袍",
      wearer: { face: [500, 230] },
      polygons: [
        [
          [100, 250],
          [910, 250],
          [910, 900],
          [100, 900],
        ],
      ],
    },
    color: "#DC9A2D",
    recipe: recipe.map((i) => pigments[i]),
    mixed,
    score: 99,
  };
  const first = [{ id: "one", p }];
  const changed = [{ id: "one", p: { ...p, color: mixed, score: 100 } }];
  const raw = collectAll(first);
  assert.deepEqual([...restoredIds(first, raw)], ["one"]);
  assert.equal(restoredIds(changed, raw).size, 0);
  assert.throws(
    () => collectAll([{ id: "one", p: { ...p, score: 100 } }]),
    /得分/,
  );
  const runs = [first, first, changed].map((rows, n) => ({ n, rows }));
  const mode = (n) => (n === 2 ? "small" : "base");
  const study = retention(runs, mode);
  assert.equal(study.scaled.passes, 1);
  const saves = replaySaves(runs, study, mode);
  assert.deepEqual(saves.base, {
    comparable: 1,
    restored: 1,
    stillEligibleButChanged: 0,
  });
  assert.deepEqual(saves.scaled, {
    comparable: 1,
    restored: 0,
    stillEligibleButChanged: 1,
  });
});

import { pixelAt } from "../studio/screening/rescale.mjs";
test("同点缩图对照按像素中心映射，保留横纵比例与通道顺序", () => {
  const original = { width: 3, height: 2 };
  const src = {
    width: 2,
    height: 1,
    data: Uint8Array.of(0, 0, 13, 255, 255, 21, 2, 255),
  };
  assert.deepEqual(pixelAt([0, 1], original, src), {
    point: [0, 0],
    color: "#00000D",
  });
  assert.deepEqual(pixelAt([1, 0], original, src), {
    point: [1, 0],
    color: "#FF1502",
  });
  assert.throws(() => pixelAt([3, 1], original, src));
});
