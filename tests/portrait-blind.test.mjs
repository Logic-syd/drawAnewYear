import { test } from "node:test";
import assert from "node:assert/strict";
import { blindPage, summarizeVotes } from "../studio/portrait/blind.mjs";

// Synthetic ballots are only used in these unit tests.
const trial = {
  id: "p1",
  image:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  prompt: "点左边的外袍",
  size: [800, 800],
  focus: [50, 100, 400, 700],
  sample: [274, 301],
  polygons: [
    [
      [100, 200],
      [200, 200],
      [200, 400],
      [100, 400],
    ],
    [
      [300, 300],
      [500, 300],
      [500, 550],
      [300, 550],
    ],
  ],
  colors: ["#888877", "#111111", "#FF0000", "#445522", "#123498"],
};
const trials = [trial, { ...trial, id: "p2" }];
const { version } = summarizeVotes(trials);
const votes = () =>
  [1, 2, 3].map((n) => ({
    version,
    voter: String(n).padStart(32, "0"),
    answers: [1, 0].map((index) => ({
      index,
      ms: 3000,
      point: [274, 301],
      picks: trial.colors.slice(0, 2),
      crop: "same",
    })),
  }));

test("盲测 · 页面隐藏答案及坐标，标识随题目和答案改变", () => {
  const html = blindPage([{ ...trial, prompt: "</script>" }]);
  assert.ok(html.includes("\\u003c/script>"));
  assert.ok(!html.includes("274,301"));
  assert.ok(!html.includes("100,200"));
  assert.ok(!html.includes(trial.colors.join('","')));
  for (const field of [
    { image: trial.image + "AA" },
    { prompt: "换个题目" },
    { colors: [...trial.colors].reverse() },
    { focus: [51, 100, 400, 700] },
    { polygons: [trial.polygons[0]] },
  ]) {
    assert.notEqual(
      summarizeVotes([{ ...trial, ...field }, trials[1]]).version,
      version,
    );
  }
  assert.throws(() => blindPage([trial, trial]), /无效/);
  assert.throws(
    () => blindPage([{ ...trial, colors: trial.colors.map(() => "#999999") }]),
    /无效/,
  );
  assert.throws(
    () => blindPage([{ ...trial, focus: [0, 0, 801, 800] }]),
    /无效/,
  );
});

test("盲测 · 未交、缺题、重复、版本错与非法坐标都不能凑成三份有效答卷", () => {
  const empty = summarizeVotes([]);
  assert.equal(empty.status, "pending");
  assert.equal(empty.metrics.hit.percent, null);
  const a = votes();
  const invalid = [
    null,
    { ...a[2], version: "v1" },
    { ...a[2], voter: [a[2].voter] },
    { ...a[2], answers: [] },
    { ...a[2], answers: [a[2].answers[0], a[2].answers[0]] },
    ...[
      { ms: -1 },
      { crop: "unknown" },
      { point: [450, 258] },
      { point: [123, Infinity] },
      { picks: ["#000000", "#111111"] },
      { picks: ["#111111", "#111111"] },
      { ms: NaN },
    ].map((fields) => ({
      ...a[2],
      answers: [{ ...a[2].answers[0], ...fields }, a[2].answers[1]],
    })),
  ];
  const pending = summarizeVotes(trials, [...a.slice(0, 2), a[1], ...invalid]);
  assert.equal(pending.ballots, 2);
  assert.equal(pending.rejected.length, invalid.length + 1);
  assert.equal(pending.status, "pending");
  for (const m of Object.values(pending.metrics)) assert.equal(m.passed, null);
});

test("盲测 · 以底图坐标计算命中与用时，计入失败票，取景持平算通过", () => {
  const a = votes();
  a[1].answers[0].point = [99, 194];
  assert.equal(summarizeVotes(trials, a).status, "pass");
  a[0].answers[1].point = [70, 789];
  a[0].answers[0].point = null;
  a[1].answers[0].ms = 3001;
  a[1].answers[1].crop = "worse";
  const result = summarizeVotes(trials, a);
  assert.equal(result.status, "fail");
  assert.deepEqual(result.metrics.hit, {
    count: 4,
    total: 6,
    percent: 66.7,
    target: 90,
    passed: false,
  });
  assert.equal(result.metrics.fast.count, 3);
  assert.equal(result.metrics.crop.passed, true);
});

test("盲测 · 颜色以过半票统计，首选、前二与都不像单独记录", () => {
  const a = votes();
  a[0].answers[0].picks.reverse();
  a[1].answers[0].picks.reverse();
  const result = summarizeVotes(trials, a);
  assert.equal(result.metrics.first.percent, 50);
  assert.equal(result.metrics.topTwo.percent, 100);
  assert.equal(result.status, "fail");
  a[0].answers[0].picks = [];
  a[1].answers[0].picks = [];
  const miss = summarizeVotes(trials, a);
  assert.equal(miss.metrics.topTwo.percent, 50);
  assert.equal(miss.rows[1].none, 2);
});

test("盲测 · 原景与全画相同时不展示比较题，也不能当作取景通过", () => {
  const deck = trials.map((t) => ({ ...t, focus: [0, 0, ...t.size] }));
  const { version } = summarizeVotes(deck);
  const a = votes().map((b) => ({
    ...b,
    version,
    answers: b.answers.map((item) => ({ ...item, crop: null })),
  }));
  const full = summarizeVotes(deck, a);
  assert.equal(full.ballots, 3);
  assert.equal(full.status, "pending");
  assert.equal(full.metrics.crop.passed, null);
  assert.equal(full.metrics.crop.total, 0);
  assert.equal(full.metrics.fast.passed, true);
  assert.equal(
    summarizeVotes(
      trials,
      a.map((b) => ({ ...b, version: summarizeVotes(trials).version })),
    ).ballots,
    0,
  );
});
