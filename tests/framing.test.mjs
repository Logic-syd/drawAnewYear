import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fingerprint } from "../studio/portrait/cache.mjs";
import {
  measure,
  validFocus,
  ringMargin,
  screens,
  protocol,
} from "../studio/framing/metrics.mjs";
import { propose } from "../studio/framing/propose.mjs";
import { paired, checkInputs, regressions } from "../studio/framing/audit.mjs";
import { verifyRecords } from "../studio/framing/records.mjs";
import {
  forms,
  blindScore,
  makeTrials,
  jointScore,
} from "../studio/framing/blind.mjs";

const size = [1000, 1000],
  face = [500, 350],
  sample = [450, 580],
  full = [0, 0, ...size];
const garment = [
  [
    [300, 440],
    [650, 440],
    [650, 760],
    [300, 760],
  ],
];
test("取景 · 参照衣物按并集计数，阴影、同一处重叠不能重复增大面积", () => {
  const a = measure(size, full, garment, face);
  const b = measure(size, full, [...garment, ...garment], face);
  assert(a.pass);
  assert.deepEqual(a, b);
  assert(Math.abs(a.fraction - 0.112) < 0.001);
});
test("取景 · 留住白圈但裁到额头、裁掉半身或只剩小块不能过", () => {
  for (const [focus, why] of [
    [[200, 349, 550, 551], "脸部余量不足"],
    [[180, 150, 350, 740], "裁掉过多衣物"],
  ]) {
    assert(ringMargin(size, focus, sample, screens[0]) > 10);
    assert(measure(size, focus, garment, face).errors.includes(why));
  }
  const tiny = [
    [
      [445, 550],
      [460, 550],
      [460, 610],
      [445, 610],
    ],
  ];
  assert(measure(size, full, tiny, face).errors.includes("小屏衣物面积不足"));
  assert(
    measure(size, full, garment, face, face).errors.includes("小人物放大不足"),
  );
});
test("取景 · 边界按真实像素中心，单点进框不代表白圈完整", () => {
  for (const f of [
    [0, 0, 20, 0],
    [-1, 0, 2, 2],
    [0, 0, 1001, 20],
    [0, 1.3, 1, 1],
    [1, 1, Infinity, 3],
    undefined,
  ]) {
    assert(!validFocus(size, f));
    assert(!measure(size, f, garment, face).pass);
  }
  for (const p of [
    [0, 100],
    [999, 500],
    [300, 0],
    [300, 999],
    [null, 100],
    [NaN, 500],
  ]) {
    assert(ringMargin(size, full, p, screens[1]) < 10);
  }
});
test("取景 · 相邻脸贴着裁边时保留同伴，取色点和目标不漂移", () => {
  const faces = [face, [250, 320]];
  const input = { size, polygons: garment, face, sample, faces };
  const copy = structuredClone(input);
  const box = propose(input);
  assert.deepEqual(input, copy);
  assert(validFocus(size, box));
  assert(measure(size, box, garment, face, face).pass);
  assert(box[0] < faces[1][0]);
  for (const f of screens) assert(ringMargin(size, box, sample, f) >= 10);
});
test("取景 · 固定两轮逐件求交集，任何一轮的旧题退步都要查", () => {
  const ok = { id: "X", pass: true },
    bad = { id: "X", pass: false };
  assert.deepEqual(
    paired([
      [ok, bad],
      [bad, ok],
    ]),
    { first: 1, second: 1, count: 0, total: 2 },
  );
  assert.deepEqual(
    regressions({ pairs: [[ok, bad]] }, { pairs: [[bad, ok]] }),
    ["X 第1轮"],
  );
  assert.throws(() => checkInputs([{}]), /完整回放/);
  assert.throws(() => checkInputs([{}, {}]), /基线不符/);
});
function demo() {
  const target = {
    key: "XX-0",
    main: true,
    prompt: "坐着的女子身上的上衣",
    focus: [200, 150, 500, 700],
  };
  const r = { id: "XX", size, targets: [target] };
  const trial = makeTrials(
    { pairs: [[r, r]] },
    new Map([["XX", { preview: "demo" }]]),
  );
  const refs = { XX: { targets: [{ polygons: garment }] } };
  const answers = forms(trial).map((v) => ({ ...v, points: [[500, 600]] }));
  return { trial, refs, answers };
}
test("取景 · 匿名题面只含图像来源摘要、显示数据和题干，原画回投计分", () => {
  const { trial, refs, answers } = demo();
  assert.deepEqual(Object.keys(trial[0][0].body).sort(), [
    "focus",
    "height",
    "preview",
    "prompt",
    "size",
    "width",
  ]);
  assert.notEqual(answers[0].deck, answers[1].deck);
  const score = blindScore(trial, answers, refs);
  assert.deepEqual(score.pairs[0][0].src, [450, 570]);
  assert.equal(score.stats.count, 1);
  assert(!score.pass); // one easy question isn't an acceptance set
});
test("取景 · 换题、漏答、非数字坐标或复制另一轮答卷均不能过", () => {
  const { trial, refs, answers } = demo();
  assert.throws(
    () => blindScore(trial, [answers[0], answers[0]], refs),
    /题面/,
  );
  assert(!blindScore(trial, [], refs).pass);
  answers[0].points[0] = [0, 0];
  assert.equal(blindScore(trial, answers, refs).stats.count, 0);
  answers[0].points[0] = "unclear";
  assert.equal(blindScore(trial, answers, refs).stats.count, 0);
  answers[0].points[0] = [20, NaN];
  assert.throws(() => blindScore(trial, answers, refs), /坐标/);
  trial[0][0].token = "new";
  assert.throws(() => blindScore(trial, answers, refs), /题面/);
});
test("取景 · v1 验收约定在试跑前固定，首轮记录不覆盖", () => {
  const file = new URL("./framing/protocol.json", import.meta.url);
  assert.equal(
    fingerprint(readFileSync(file, "utf8").replaceAll("\r\n", "\n")),
    "0a2ea21a4a5da78769cbe782a7ffe02865dcfd944db5ee8f665a5477605cf59c",
  );
  assert.equal(protocol.totals.targets, 59);
});
test("取景 · 不能改一张答卷、一道标准或头饰位置来刷分", () => {
  verifyRecords();
  for (const name of [
    "protocol.json",
    "crowns.json",
    "answer1.json",
    "answer2.json",
  ]) {
    assert.throws(
      () =>
        verifyRecords((file) => {
          const raw = readFileSync(
            new URL("../" + file, import.meta.url),
            "utf8",
          ).replaceAll("\r\n", "\n");
          if (!file.endsWith("/" + name)) return raw;
          if (name === "protocol.json")
            return raw.replace('"paintings": 41', '"paintings": 40');
          if (name === "crowns.json")
            return raw.replace('"L07": 80', '"L07": 90');
          const vote = JSON.parse(raw);
          vote.points[0][0]++;
          return JSON.stringify(vote);
        }),
      /冻结/,
    );
  }
});
test("取景 · 识别漏掉的衣服留在指认分母，不能拿其他画替换", () => {
  const { trial, refs } = demo();
  trial[0][0].body = null;
  trial[0][0].token = null;
  const answers = forms(trial);
  answers[1].points = [[500, 600]];
  const score = blindScore(trial, answers, refs);
  assert.deepEqual(score.stats, { first: 0, second: 1, count: 0, total: 1 });
  assert.equal(score.pairs[0][0].why, "识别缺失");
});
test("取景 · 几何和指认分开达标仍须验同一幅，同时要求同画两件", () => {
  const after = { pairs: [] },
    blind = { pairs: [] };
  for (let i = 0; i < 45; i++) {
    const targets = [{ key: i + "-0", main: true }];
    if (i === 44) targets.push({ key: i + "-1", main: true });
    const r = {
      id: i,
      targets,
      pass: i >= 3,
      multi: i >= 10 && i < 29,
      small: i >= 30 && i < 35,
    };
    after.pairs.push([r, r]);
    for (const t of targets) {
      const a = { key: t.key, pass: i !== 3 && t.key !== "44-1" };
      blind.pairs.push([a, a]);
    }
  }
  const combined = jointScore(after, blind);
  assert.deepEqual(combined.failed, [0, 1, 2, 3, 44]);
  assert(!combined.pass);
  blind.pairs.at(-1)[0].pass = true;
  assert(jointScore(after, blind).pass);
});
