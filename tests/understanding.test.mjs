import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseScene,
  parseCloseup,
  sceneRequest,
  closeupRequest,
} from "../studio/vision.mjs";
import {
  grade,
  pair,
  metrics,
  linkPick,
} from "../studio/understanding/score.mjs";
import { references } from "../studio/understanding/reference.mjs";
import { linkScene } from "../studio/scene.ts";
import { applyVerification, faceSheet, crowded } from "../studio/closeup.ts";
import { sceneView } from "../studio/sceneView.ts";
import { group } from "../studio/understanding/audit.mjs";
import { usableDye } from "../studio/palette.ts";
const woman = {
  id: 7,
  kind: "女子",
  face: [280, 230],
  cue: "左边坐在榻上的女子",
};
const girl = { id: 2, kind: "孩童", face: [650, 200], cue: "右边站着的孩童" };
const garment = {
  label: "上衣",
  layer: "主衣",
  owner: 7,
  tone: "绿",
  polygons: [
    [
      [200, 280],
      [350, 280],
      [350, 530],
      [200, 530],
    ],
  ],
  anchors: [[295, 440]],
};
const prior = {
  person: 0,
  main: true,
  piece: "左绿",
  tones: ["绿"],
  labels: ["上衣"],
  polygons: garment.polygons,
};
const ref = {
  people: [
    { name: "甲", face: woman.face, role: "成人" },
    { name: "乙", face: girl.face, role: "孩童" },
  ],
  targets: [prior],
};
const scene = { people: [girl, woman], regions: [garment] };
const decode = (people = scene.people, regions = scene.regions) =>
  parseScene(JSON.stringify({ people, regions }));
test("0.8 · 两组原图和 59 件衣物冻结，旧 26 件参照仍是主参照", () => {
  const r = Object.values(references());
  assert.equal(r.length, 45);
  assert.equal(r.flatMap((x) => x.people).length, 81);
  assert.equal(r.flatMap((x) => x.targets).length, 59);
  assert.equal(
    r.filter((x) => x.legacy).flatMap((x) => x.targets.filter((t) => t.main))
      .length,
    26,
  );
  assert.equal(r.flatMap((x) => x.targets.filter((t) => t.layer)).length, 14);
});
test("0.8 · 接口只发缩略图与提示，人物或衣物字段缺失、越界、归属不明均拒绝", () => {
  const req = JSON.parse(sceneRequest(Buffer.from("abcd")));
  assert.equal(req.model, "gpt-6.1-sol");
  assert.deepEqual(Object.keys(req).sort(), [
    "max_completion_tokens",
    "messages",
    "model",
    "response_format",
  ]);
  assert.equal(
    req.messages[0].content[1].image_url.url,
    "data:image/jpeg;base64,YWJjZA==",
  );
  assert.deepEqual(decode(), scene);
  assert.deepEqual(decode([], []), { people: [], regions: [] });
  assert.throws(() => parseScene('{"regions":[]}'));
  assert.throws(() => decode([woman, woman]));
  for (const fields of [
    { face: [-1, 4] },
    { face: [1.1, 100] },
    { id: 1.9 },
    { kind: "路人" },
    { cue: "<img>" },
    { cue: "  " },
    { cue: "a".repeat(61) },
  ])
    assert.throws(() => decode([{ ...woman, ...fields }], []));
  for (const fields of [
    { owner: 23 },
    { owner: 2.5 },
    { owner: "7" },
    { owner: null },
    { layer: "腰带" },
    { label: "腰带" },
    { tone: undefined },
    { anchors: undefined },
    { polygons: [[]] },
  ])
    assert.throws(() => decode(undefined, [{ ...garment, ...fields }]));
});
test("0.8 · 按脸一一匹配，不拿人物顺序、题目色或姓名猜人", () => {
  assert.deepEqual(
    pair([
      [0.9, 0.7],
      [0.8, null],
    ]),
    [1, 0],
  );
  assert.deepEqual(pair([[1], [0.9]]), [0, -1]);
  const good = grade(ref, scene);
  assert(good.strict);
  assert.equal(good.persons[0].id, 7);
  assert.equal(good.persons[1].id, 2);
  const wrong = { ...scene, regions: [{ ...garment, owner: 2 }] };
  const fail = grade(ref, wrong);
  assert(fail.complete && !fail.success && !fail.targets[0].owner);
  const pick = { garment: { index: 0 }, sample: [275, 410] };
  assert.equal(linkPick(ref, scene, good, pick, [1000, 1000]), 0);
  assert.equal(linkPick(ref, wrong, fail, pick, [1000, 1000]), -1);
  assert.equal(
    linkPick(ref, scene, good, { ...pick, sample: [180, 250] }, [1000, 1000]),
    -1,
  );
  assert(
    !grade(ref, { ...scene, people: [{ ...girl, face: [735, 200] }, woman] })
      .success,
  );
  assert(
    !grade(ref, { ...scene, people: [{ ...girl, kind: "女子" }, woman] })
      .success,
  );
  assert(!grade(ref, { ...scene, people: [woman] }).success);
  assert(
    !grade(ref, { ...scene, people: [woman, girl, { ...girl, id: 3 }] })
      .success,
  );
});
test("0.8 · 缺画、重报、镜像位置、跨人、色系、衣类和重复借用都不能过关", () => {
  const r = grade(
    { ...ref, targets: [prior, { ...prior, main: false }] },
    scene,
  );
  assert(r.success && !r.strict);
  assert.equal(r.targets.filter((t) => t.correct).length, 1);
  for (const fields of [
    { tone: "蓝" },
    { label: "披风" },
    {
      polygons: [
        [
          [580, 270],
          [810, 270],
          [790, 550],
        ],
      ],
    },
  ])
    assert(
      !grade(ref, { ...scene, regions: [{ ...garment, ...fields }] }).success,
    );
  const empty = { people: [], regions: [], error: "未识别" };
  const ms = metrics([{ ...grade(ref, empty), ...empty }]);
  assert.equal(ms.joint.count, 0);
  assert.equal(ms.joint.total, 1);
  assert.equal(ms.recall.total, 2);
  assert.equal(ms.precision.pass, false);
  assert.equal(ms.complete.pass, false);
  assert(!group([]).passed);
});
test("0.8 · 人群复看仅剔除非人脸及其衣物，存疑禁止出题，编号不重排", () => {
  const people = [woman, { ...girl, face: [345, 209] }];
  const src = {
    width: 64,
    height: 112,
    data: new Uint8ClampedArray(64 * 112 * 4),
  };
  assert.deepEqual(crowded(src, scene.people), []);
  assert.equal(faceSheet(src, scene.people), null);
  const sheet = faceSheet(src, people);
  assert.deepEqual(sheet.ids, [7, 2]);
  assert.deepEqual(
    [...sheet.image.slice(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
  );
  const q = JSON.parse(closeupRequest(Buffer.from(sheet.image), 2));
  assert.match(q.messages[0].content[1].image_url.url, /^data:image\/png/);
  assert.throws(() => closeupRequest(Buffer.from("a"), 1));
  assert.throws(() => parseCloseup('{"verdicts":["人脸","不详"]}', 2));
  assert.throws(() => parseCloseup('{"verdicts":["人脸"]}', 2));
  const initial = { people, regions: [garment, { ...garment, owner: 2 }] };
  const keep = applyVerification(initial, {
    ids: [2, 7],
    verdicts: ["非人脸", "人脸"],
  });
  assert.deepEqual(keep, { people: [woman], regions: [garment] });
  const maybe = linkScene(
    applyVerification(initial, { ids: [2, 7], verdicts: ["人脸", "存疑"] }),
  );
  assert(maybe.regions.every((g) => g.excluded));
  assert(
    !usableDye({
      garment: { ...maybe.regions[1], pixels: 400 },
      passed: true,
      score: 100,
      recipe: Array(9).fill("朱砂"),
    }),
  );
  assert.throws(() =>
    applyVerification(initial, { ids: [2, 2], verdicts: ["人脸", "人脸"] }),
  );
});
test("0.8 · 叠穿按人划分，保留衣袖与原始叫法，不借另一人的背心改衣类", () => {
  const vest = { ...garment, label: "马甲", layer: "外罩", tone: "蓝" };
  const under = {
    ...garment,
    label: "外袍",
    polygons: [
      [
        [110, 320],
        [220, 330],
        [220, 445],
      ],
      [
        [350, 330],
        [455, 355],
        [448, 432],
      ],
    ],
  };
  const skirt = {
    ...garment,
    label: "长裙",
    layer: "下装",
    polygons: [
      [
        [215, 540],
        [352, 540],
        [370, 887],
      ],
    ],
  };
  const r = linkScene({ ...scene, regions: [under, vest, skirt] });
  assert.equal(r.regions[0].label, "上衣");
  assert.equal(r.regions[0].layer, "内搭");
  assert.deepEqual(r.regions[0].sleeves, under.polygons);
  assert.equal(r.regions[0].modelLabel, "外袍");
  assert.equal(r.regions[1].label, "马甲");
  assert.equal(
    linkScene({ ...scene, regions: [under, { ...vest, owner: 2 }, skirt] })
      .regions[0].label,
    "外袍",
  );
  assert.equal(
    linkScene({ ...scene, regions: [under, vest] }).regions[1].description,
    "长罩衣",
  );
});
test("0.8 · 题面不引用可能看错的道具，报告转义文件名", () => {
  const people = [
    { ...woman, cue: "拿团扇的女子" },
    { ...girl, kind: "女子", cue: "那位姑娘" },
  ];
  const result = linkScene({ ...scene, people });
  assert.match(result.people[0].cue, /左边/);
  assert.match(result.people[1].cue, /右边/);
  assert(!result.people[0].cue.includes("团扇"));
  const html = sceneView({
    scene: result,
    name: "<img onerror=alert(1)>",
    size: [800, 1300],
    folder: "0001",
    thumbnail: "data:image/png;base64,ABCD",
    swatches: [],
  });
  assert(!html.includes("<img onerror"));
  assert(html.includes("&lt;img"));
});
import { checkRoles, roleMetrics } from "../studio/understanding/roles.mjs";
test("0.8 · 角色加验会拦下成人身份颠倒的错题，保留首轮成人与孩童判定", () => {
  const named = {
    ...ref,
    people: [{ ...ref.people[0], name: "左侧女子" }, ref.people[1]],
  };
  const swap = { ...scene, people: [girl, { ...woman, kind: "男子" }] };
  const result = grade(named, swap);
  assert(result.strict);
  const roles = checkRoles(named, result, swap);
  assert(!roles.full);
  assert.equal(roles.people[0].kind, "女子");
  assert.deepEqual(roles.targets, [false]);
  assert(
    !roleMetrics([{ roles }], {
      minPeople: 0.95,
      minPaintings: 0.9,
      minJoint: 0.9,
    }).full.pass,
  );
  const stored = Object.values(references());
  assert.equal(
    stored.flatMap((r) => r.people).filter((p) => p.role !== "不定").length,
    80,
  );
});
test("0.8 · 披挂下唯一的上衣归主衣，只有零碎袖口或另有马甲时保留内搭", () => {
  const top = { ...garment, layer: "内搭" };
  const cape = { ...garment, label: "披风", layer: "外罩" };
  const skirt = {
    ...garment,
    label: "长裙",
    layer: "下装",
    polygons: [
      [
        [180, 535],
        [370, 535],
        [399, 850],
        [173, 850],
      ],
    ],
  };
  const dress = (blouse, over) =>
    linkScene({ ...scene, regions: [blouse, over, skirt] }).regions[0];
  assert.equal(dress(top, cape).layer, "主衣");
  assert.equal(dress(top, cape).modelLayer, "内搭");
  assert.equal(dress(top, { ...cape, label: "马甲" }).layer, "内搭");
  assert.equal(dress({ ...top, label: "衣袖" }, cape).layer, "内搭");
  assert.equal(
    dress(
      {
        ...top,
        polygons: [
          [
            [186, 300],
            [221, 298],
            [224, 478],
          ],
        ],
      },
      cape,
    ).layer,
    "内搭",
  );
  assert.equal(dress(top, { ...cape, owner: 2 }).layer, "内搭");
});
import { similarFabric } from "../studio/garmentDyes.ts";
import { dyePriority } from "../studio/palette.ts";
import { sourceChanges } from "../studio/understanding/audit.mjs";
test("0.8 · 同画异人对比真实颜色，青蓝相近可标为易混，避免把中性色算成同一色系", () => {
  assert.equal(similarFabric("#3D5766", "#314958"), true);
  assert.equal(similarFabric("#3D5766", "#9595A1"), false);
  assert.equal(similarFabric("#666666", "#696969"), false);
  assert.equal(similarFabric("#3D5766", "#446C3D"), false);
});
test("0.8 · 外层上衣同面积有优先权，明显的大件不能被小马甲挤掉，列表后段顺序不影响排名", () => {
  const value = (index, label, layer, pixels = 400) =>
    dyePriority({
      color: "#35799A",
      garment: { ...garment, label, layer, index, wearer: woman, pixels },
    });
  assert(value(3, "马甲", "外罩") > value(0, "上衣", "内搭"));
  assert(value(3, "外衣", "外罩") > value(0, "外袍", "主衣"));
  assert(value(3, "外衣", "外罩") === value(8, "外衣", "外罩"));
  assert(value(0, "马甲", "外罩", 150) < value(8, "上衣", "主衣", 500));
  assert(value(0, "披帛", "外罩") < value(3, "上衣", "主衣"));
  assert.deepEqual(sourceChanges(), []);
});
import { validFaces, parseRoles, roleRequest } from "../studio/roleRequest.mjs";
import { reviewPositions, applyRoleReview } from "../studio/roleReview.ts";
test("0.8 · 角色复核只给图和位置，逐人验证角色和可见依据", () => {
  for (const bad of [
    null,
    1,
    "",
    "00,2",
    "-1,1",
    "1, 2",
    "1,2|",
    "1,2|0,1001",
    "3,3提示",
    "1,2\n",
    Array(13).fill("0,0").join("|"),
  ]) {
    assert.equal(validFaces(bad), 0);
    assert.throws(() => roleRequest(Buffer.alloc(2), bad));
  }
  assert.equal(validFaces("1000,0|0,1000"), 2);
  assert.equal(reviewPositions([woman]), null);
  assert.equal(reviewPositions(Array(13).fill(girl)), null);
  const positions = reviewPositions([woman, girl]);
  assert.equal(positions, "280,230|650,200");
  const req = JSON.parse(roleRequest(Buffer.from([255, 216, 255]), positions));
  const content = req.messages[0].content;
  assert.equal(req.max_completion_tokens, 1200);
  assert(content[0].text.endsWith(positions + "。"));
  assert(!content[0].text.includes(woman.cue));
  assert.equal(content[1].image_url.url, "data:image/jpeg;base64,/9j/");
  const role = { kind: "女子", clue: "成人发髻" };
  const parse = (roles) => parseRoles(JSON.stringify({ roles }), 2);
  for (const bad of [
    [role],
    [role, role, role],
    ...[
      { clue: "   " },
      { clue: "<" },
      { clue: "x".repeat(65) },
      { kind: "成人" },
    ].map((e) => [role, { ...role, ...e }]),
  ])
    assert.throws(() => parse(bad));
  assert.deepEqual(parse([role, role]).roles, [role, role]);
});
test("0.8 · 初判未定可补全，矛盾时不把衣服发给错误的人，冲突也计入失败", () => {
  const verdict = (kind) => ({ clue: "画中衣冠", kind });
  const fix = (initial, second) =>
    applyRoleReview(
      { people: [girl, { ...woman, kind: initial }], regions: [garment] },
      { ids: [2, 7], roles: [verdict("孩童"), verdict(second)] },
    );
  const resolved = linkScene(fix("未明", "女子"));
  assert.equal(resolved.people[1].kind, "女子");
  assert.equal(resolved.people[1].modelKind, "未明");
  assert(!resolved.regions[0].excluded);
  const truth = {
    ...ref,
    people: [{ ...ref.people[0], name: "左女子" }, ref.people[1]],
  };
  for (const kinds of [
    ["女子", "男子"],
    ["男子", "女子"],
    ["女子", "孩童"],
    ["孩童", "女子"],
    ["女子", "未明"],
  ]) {
    const changed = linkScene(fix(...kinds));
    const wearer = changed.people[1];
    assert.equal(wearer.disputed, true);
    assert.equal(changed.regions[0].excluded, "角色判断不一致");
    assert(!wearer.cue.includes("女子"));
    assert.equal(checkRoles(truth, grade(truth, changed), changed).full, false);
  }
  assert.equal(checkRoles(truth, grade(truth, resolved), resolved).full, true);
  assert.throws(() =>
    applyRoleReview(scene, {
      ids: [7, 2],
      roles: [verdict("女子"), verdict("孩童")],
    }),
  );
  assert.throws(() =>
    applyRoleReview(scene, { ids: [2, 7], roles: [verdict("女子")] }),
  );
});
import { paired, validateRound } from "../studio/understanding/stability.mjs";
test("0.8 · 两轮统计逐幅逐件求交集，不能挑每轮较好的答案凑通过", () => {
  const mock = (a, b) => ({
    roles: {
      full: a && b,
      people: [
        { correct: a, kind: "女子" },
        { correct: false, kind: null },
      ],
      targets: [a, b],
    },
    persons: [{}, {}],
    targets: [
      { layer: null, iou: 0.27 },
      { layer: true, iou: 0.5 },
    ],
    legacy: true,
    first: a,
    items: [],
  });
  const result = paired([
    [mock(true, false), mock(false, true)],
    [mock(true, true), mock(true, true)],
    [mock(true, true), mock(false, true)],
  ]);
  assert.equal(result.full.total, 3);
  assert.equal(result.full.count, 1);
  assert.equal(result.full.first, 2);
  assert.equal(result.full.second, 1);
  assert.equal(result.dressed.count, 3);
  assert.equal(result.people.total, 3);
  assert.equal(result.people.count, 1);
  assert.equal(result.overlap[1].count, 2);
  assert.equal(result.primary.pass, false);
  assert.throws(() => validateRound({ repeat: false }, true, {}));
});
import {
  fabricPoints,
  otherWearer,
} from "../studio/understanding/evidence.mjs";
import { garmentDyes } from "../studio/garmentDyes.ts";
test("0.8 · 内部点必须同时落在原参照与模型轮廓内，跨人白圈单独诊断", () => {
  const row = {
    ...scene,
    size: [1000, 1000],
    roles: { targets: [true] },
    ref,
    targets: [{ index: 0, correct: true, layer: null }],
    regions: [
      {
        ...garment,
        anchors: [
          [100, 100],
          [255, 322],
        ],
      },
    ],
  };
  assert.deepEqual(fabricPoints(row, 0), { first: false, any: true });
  assert.equal(otherWearer(row, { garment, sample: [260, 320] }), false);
  assert.equal(
    otherWearer(row, { garment: { ...garment, owner: 2 }, sample: [260, 320] }),
    true,
  );
  assert.equal(
    otherWearer(row, { garment: { ...garment, owner: 2 }, sample: [31, 11] }),
    false,
  );
  row.roles.targets[0] = false;
  assert.deepEqual(fabricPoints(row, 0), { first: false, any: false });
  row.roles.targets[0] = true;
  row.regions[0].polygons = [
    [
      [400, 200],
      [450, 320],
      [405, 920],
    ],
  ];
  assert.deepEqual(fabricPoints(row, 0), { first: false, any: false });
});
test("0.8 · 没有目标穿着者时不把他人衣物或不明布料塞进首题", () => {
  const img = {
    width: 10,
    height: 10,
    data: new Uint8ClampedArray(400).fill(200),
  };
  for (const kind of ["男子", "孩童", "未明"]) {
    const initial = { people: [{ ...woman, kind }], regions: [garment] };
    const linked = linkScene(initial);
    assert.equal(linked.regions.length, 1);
    assert(linked.regions[0].excluded);
    assert.deepEqual(garmentDyes(img, linked.regions), []);
  }
  const disputed = linkScene(
    applyVerification(scene, { ids: [2, 7], verdicts: ["人脸", "存疑"] }),
  );
  assert.equal(disputed.regions[0].excluded, "人脸待确认");
  assert.deepEqual(garmentDyes(img, disputed.regions), []);
});
