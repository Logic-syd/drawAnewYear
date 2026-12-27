import test from "node:test";
import assert from "node:assert/strict";
import { assess, rejection } from "../studio/screening/assess.ts";
import { selection, applyDecisions } from "../studio/screening/decision.ts";
import {
  garmentDyes,
  faithful,
  curate,
  preferReadable,
  samplingPanels,
} from "../studio/screening/adapter.ts";
import { clearerSample } from "../studio/screening/sample.ts";
import { painting } from "../studio/fabric/texture.ts";
import { screen, selectionTable, readyFiles } from "../studio/fabric/screen.ts";
import { strFromU8 } from "fflate";
import {
  commonCore,
  sameDress,
  stability,
  specified,
} from "../studio/screening/consistency.mjs";

const wearer = { id: 1, kind: "女子", face: [500, 145], cue: "站着的女子" };
const robe = [180, 230, 820, 910];
function piece([x, y, u, v] = robe, props = {}) {
  return {
    wearer,
    owner: wearer.id,
    tone: "蓝",
    label: "外袍",
    layer: "主衣",
    polygons: [
      [
        [x, y],
        [u, y],
        [u, v],
        [x, v],
      ],
    ],
    ...props,
  };
}
function sample(
  colors,
  regions = [piece()],
  paper = 0xe2c89c,
  width = 180,
  height = 270,
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = ((x + 0.5) * 1000) / width,
        v = ((y + 0.5) * 1000) / height;
      const i = regions.findIndex((g) =>
        g.polygons.some(
          ([[a, b], , [c, d]]) => u >= a && u < c && v >= b && v < d,
        ),
      );
      const value = i < 0 ? paper : colors;
      const rgb = typeof value === "function" ? value(u, v, i) : value;
      data.set(
        [rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255],
        (x + y * width) * 4,
      );
    }
  const scene = {
      people: [
        ...new Map(regions.map((g) => [g.wearer.id, g.wearer])).values(),
      ],
      regions,
    },
    src = { data, width, height };
  const checks = assess(src, scene);
  const checked = applyDecisions(scene, checks);
  return { src, scene, checks, checked, ...selection(checked) };
}
const reason = (...args) => sample(...args).reason;
test("大面积近黑、无明显色相、与画纸融为一体的衣物不出题", () => {
  for (const c of [0x2b2835, 0x151515, 0x383440])
    assert.equal(reason(c), rejection.dark);
  for (const c of [0xfefdfa, 0x868689, 0xdddddd])
    assert.equal(reason(c), rejection.pale);
  assert.equal(reason(0xe2c89c), rejection.ground);
  assert.equal(
    reason((x) => (x < 226 ? 0xdfb865 : 0x2b2835)),
    rejection.dark,
  );
});
test("淡衣要与画底有色调差，不能单靠明暗。浅蓝仍可留", () => {
  const muted = [piece(robe, { tone: "棕" })];
  assert.equal(reason(0x807465, muted, 0xd7c8b2), rejection.ground);
  assert.equal(reason(0x807465, muted, 0xcdd6ef), "");
  assert.equal(reason(0xa0aec0, [piece()], 0xd7c8b2), "");
});
test("只在穿着者自己的罩衣隔开两袖和下摆时限制取样，保留原始轮廓", () => {
  const sleeves = [
    piece([230, 235, 505, 493]).polygons[0],
    piece([584, 218, 759, 524]).polygons[0],
  ];
  const hem = piece([297, 681, 692, 795]).polygons[0];
  const robe = { ...piece(), screening: {}, polygons: [hem, ...sleeves] };
  const coat = piece([460, 206, 560, 680], { layer: "外罩" });
  const result = samplingPanels(robe, [robe, coat]);
  assert.deepEqual(new Set(result.polygons), new Set(sleeves));
  assert.deepEqual(robe.polygons, [hem, ...sleeves]);
  for (const other of [
    [],
    [{ ...coat, owner: 2 }],
    [{ ...coat, layer: "下装" }],
  ]) {
    assert.equal(samplingPanels(robe, [robe, ...other]), robe);
  }
  for (const g of [
    { ...robe, polygons: [hem, sleeves[0]] },
    {
      ...robe,
      polygons: [...sleeves, piece([297, 525, 692, 795]).polygons[0]],
    },
    { ...robe, label: "长裙" },
    { ...robe, excluded: "旁人" },
    { ...robe, screening: { folds: {} } },
  ])
    assert.equal(samplingPanels(g, [g, coat]), g);
});
test("白圈压边时仍须在同一衣料里找有解的真像素，不能借别人的颜色", () => {
  const { src, scene } = sample(0xc58891, [piece(robe, { tone: "粉" })]);
  const art = painting(src, scene);
  const p = {
    garment: { ...scene.regions[0], index: 0, pixels: 1200 },
    frame: { file: "test.png", focus: [0, 0, 180, 270], displayArea: 1250 },
    fabric: {
      support: 0.91,
      ring: 0.36,
      core: 0.8,
      interior: 0.52,
      overlap: 0,
      reasons: ["圈压边"],
    },
    cloth: {
      coverage: 1,
      patch: 0.8,
      contrast: 1,
      affinity: 1,
      breadth: 0.8,
      separation: 0.12,
    },
    sample: [33, 100],
    color: "#C58891",
    passed: true,
  };
  const q = clearerSample(art, p);
  assert(q && q.fabric.ring > p.fabric.ring);
  assert.equal(q.color, p.color);
  assert.deepEqual(q.fabric.reasons, []);
  assert.deepEqual(q.fabric.original, { sample: p.sample, color: p.color });
  assert.deepEqual(q.frame.localSample, q.sample);
  assert(q.score >= 99 && q.recipe.length >= 7 && q.recipe.length <= 20);
  assert.deepEqual(p.sample, [33, 100]);
  assert.equal(clearerSample(art, { ...p, passed: false }), undefined);
  art.people.fill(2);
  assert.equal(clearerSample(art, p), undefined);
});
test("大片浅蓝、豆绿、珊瑚红、深蓝、金黄都可以留，底色允许有褶皱和绣边", () => {
  for (const c of [0x7e99a0, 0x7da479, 0xd66e5e, 0x2153a4, 0xd3912d, 0xcac1d7])
    assert.equal(reason(c), "", c.toString(16));
  assert.equal(
    reason((x, y) =>
      x < 215 || x > 782
        ? 0xfefcf5
        : y > 825
          ? 0xa64c30
          : x % 88 < 22
            ? 0x587e98
            : 0x739cba,
    ),
    "",
  );
});
test("同件争色、密集条纹或碎花都不能从局部挑出一块凑题", () => {
  assert.equal(
    reason((x) => (x < 500 ? 0xac3636 : 0x438863)),
    rejection.busy,
  );
  assert.equal(
    reason((x) => (x % 31 < 15 ? 0x5092c8 : 0xb53739)),
    rejection.busy,
  );
  const mosaic = (x, y) =>
    [0xd29b4d, 0x327cac, 0xb53356, 0x478363][
      (Math.floor(x / 21) + Math.floor(y / 27)) % 4
    ];
  assert.equal(reason(mosaic), rejection.busy);
  assert.equal(reason(0x5782ac, undefined, mosaic), "");
});
test("同人一红一绿两件分开判断，交换顺序、改人物描述和改变分辨率不影响保留", () => {
  const upper = piece([180, 230, 820, 530], { label: "外衣", tone: "红" });
  const lower = piece([190, 546, 810, 910], {
    layer: "下装",
    label: "长裙",
    tone: "绿",
  });
  const color = (x, y) => (y < 538 ? 0xc14a45 : 0x54826b);
  for (const regions of [
    [upper, lower],
    [lower, upper].map((g) => ({ ...g, wearer: { ...wearer, cue: "未命名" } })),
  ]) {
    for (const wide of [135, 360])
      assert.deepEqual(
        sample(color, regions, undefined, wide, (wide * 1.5) | 0).eligible,
        [0, 1],
      );
  }
});
test("小饰物、身份有争议的女子、孩子和错误归属都不能替代妈妈的衣服", () => {
  const top = piece([180, 230, 820, 740]);
  const edge = piece([195, 750, 390, 794], { tone: "红", label: "下裙" });
  const colored = (x, y, i) => (i === 0 ? 0x252327 : 0xd54d50);
  assert.equal(sample(colored, [top, edge]).keep, false);
  assert.equal(
    reason(0x478363, [piece(robe, { label: "腰带" })]),
    rejection.trim,
  );
  for (const props of [
    { wearer: { ...wearer, kind: "孩童" } },
    { wearer: { ...wearer, disputed: true } },
    { owner: 2 },
    { excluded: "人物归属待核对" },
  ]) {
    const result = sample(0x478363, [piece(robe, props)]);
    assert.equal(result.keep, false);
    assert.equal(result.reason, props.excluded || rejection.none);
  }
  assert.equal(selection([]).keep, false);
});
test("同画一件可以出题，另一件太暗，保留原始编号且不改识别结果", () => {
  const a = sample(
    (x, y, i) => (i ? 0x5d9674 : 0x272428),
    [piece([180, 230, 820, 510]), piece([180, 521, 820, 910], { tone: "绿" })],
  );
  assert.deepEqual(a.eligible, [1]);
  assert.equal(a.checked[0].excluded, rejection.dark);
  assert.equal(a.scene.regions[0].excluded, undefined);
  assert.equal(faithful(a.checked[0], "#5D9674"), false);
  assert.equal(faithful(a.checked[1], "#5D9674"), true);
  assert.equal(faithful(a.checked[1], "#B59844"), false);
  assert.equal(faithful(a.checked[1], "#2B2835"), false);
});
test("拒绝时无配方，缺筛画信息不能绕过，误交取景任务立即失败", () => {
  const a = sample(0x2b2835);
  assert.deepEqual(garmentDyes(null, a.checked), []);
  assert.throws(() => curate(null, { regions: a.checked }), /筛选/);
  assert.throws(() => selection(a.scene.regions), /缺少/);
  assert.throws(() => applyDecisions(a.scene, []), /缺失/);
  assert.throws(() => applyDecisions(a.scene, [{ reason: "" }]), /不完整/);
  assert.throws(() => curate(null, a.scene), /筛选/);
});
test("选画表将跳过、失败、重复、暂缓、推荐分开，拦住意外混入的跳过题", () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    folder: "000" + i,
    name: i === 0 ? '=未知,"题".jpg' : i + ".jpg",
    reason: "",
  }));
  rows[0].selection = { keep: false, reason: "接近黑色", eligible: [] };
  rows[0].reason = rows[0].selection.reason;
  rows[2].duplicateOf = "0001";
  for (const i of [3, 4])
    rows[i].selection = { keep: true, reason: "", eligible: [0] };
  function col(i, reasons = []) {
    return {
      folder: rows[i].folder,
      color: "#7E99A0",
      sample: [30, 40],
      recipe: Array(9).fill("石青"),
      score: 99.1,
      passed: true,
      garment: { pixels: 500000 },
      frame: { file: rows[i].folder + "/frames/1.png" },
      fabric: { reasons },
    };
  }
  const p = col(4);
  const summary = screen(rows, [col(3, ["需复核"]), p], "1.2");
  assert.deepEqual(summary.counts, {
    skipped: 1,
    missing: 1,
    duplicate: 1,
    held: 1,
    ready: 1,
  });
  assert.equal(summary.items[0].color, undefined);
  const csv = strFromU8(selectionTable(rows));
  assert(
    csv.includes("跳过") &&
      csv.includes("'=未知," + '""题""') &&
      csv.includes("接近黑色"),
  );
  assert.throws(() => screen(rows, [col(0)], "1.2"), /不能出题/);
  rows[0].files = { "frames/1.png": new Uint8Array([255]) };
  assert.throws(() => readyFiles(rows, [col(0)]), /缺失/);
  assert.throws(() => readyFiles(rows, []), /没有推荐题/);
  assert.deepEqual(screen([rows[1]], [], "1.1").counts, {
    ready: 0,
    held: 0,
    missing: 1,
    duplicate: 0,
  });
});

test("远处的小件不能只凭局部放大入选，整幅大小和手机大小分别核对", () => {
  const tiny = sample(0x5782ac, [piece([460, 175, 540, 245])]);
  const metrics = tiny.checks[0].metrics;
  assert(
    metrics.original < 0.008 &&
      metrics.visible * metrics.base > 0.04 &&
      metrics.display * metrics.base > 720,
  );
  assert.equal(tiny.reason, rejection.small);
  const larger = sample(0x5782ac, [piece([435, 175, 565, 270])]);
  assert.equal(larger.keep, true);
});
test("淡色的小件需要和环境分开，同色的大片衣服仍可保留", () => {
  const cloth = 0x7e99a0;
  const paper = (x) => (x < 159 || x > 946 ? cloth : 0xe2c89c);
  const small = piece([180, 685, 820, 910]);
  const large = piece([180, 230, 820, 675]);
  const mixed = sample(
    (x, y, i) => (i === 0 ? 0xc55336 : cloth),
    [large, small],
    paper,
  );
  assert.deepEqual(mixed.eligible, [0]);
  assert.equal(mixed.checks[1].reason, rejection.ground);
  assert.equal(sample(cloth, [piece()], paper).keep, true);
});

// The same sleeve may be broken by white highlights and a narrow trim.
// Cover more than one hue and more than one image size.
const shaded = {
  绿: [0x425539, 0x697f51, 0x9cac82],
  蓝: [0x2a4268, 0x46688d, 0x8db0df],
  红: [0x893735, 0xbd5150, 0xe68c88],
};
function folded(tone, highlight = 0.46) {
  return (x) => {
    const u = (x % 110) / 110;
    if (u < 0.09) return tone === "红" ? 0x54704c : 0xc9573b;
    if (u < 0.09 + highlight) return 0xe7e6dc;
    return shaded[tone][
      Math.floor(((u - 0.09 - highlight) / (0.91 - highlight)) * 3)
    ];
  };
}
test("红、绿、蓝在同一衣物的多处出现，可隔着白褶和窄滚边识别", () => {
  for (const [tone, colors] of Object.entries(shaded)) {
    const parts = [piece([180, 230, 820, 495]), piece([210, 560, 780, 905])];
    const g = piece(robe, { tone, polygons: parts.flatMap((p) => p.polygons) });
    for (const width of [120, 320]) {
      const r = sample(folded(tone), [g], undefined, width, width * 1.5);
      assert.deepEqual(r.eligible, [0], tone);
      const { metrics, folds } = r.checks[0];
      assert(metrics.calm < 0.18 && folds.zones >= 5 && folds.agreement >= 0.6);
      assert(faithful(r.checked[0], "#" + colors[1].toString(16)));
      assert(!faithful(r.checked[0], "#e7e6dc"));
      assert(!faithful(r.checked[0], "#242329"));
      assert(!faithful(r.checked[0], tone === "红" ? "#54704c" : "#c9573b"));
    }
  }
});
test("模型说绿色也须有画面证据，不能拿别人的衣服、装饰或画纸来补", () => {
  const green = piece(robe, { tone: "绿" });
  assert(!sample(folded("蓝"), [green]).keep);
  assert(!sample(folded("绿", 0.78), [green]).keep);
  assert(!sample(folded("绿"), [green], shaded.绿[1]).keep);
  assert(!sample(folded("绿"), [piece(robe, { tone: "灰" })]).keep);
  const child = piece([180, 230, 820, 760], {
    owner: 2,
    wearer: { ...wearer, id: 2, kind: "孩童" },
    tone: "绿",
    excluded: "孩童衣物",
  });
  const result = sample(
    (x, y) => (y < 760 ? folded("绿")(x) : 0xe7e6dc),
    [green, child],
  );
  assert(!result.keep);
  // A green shoulder alone is not evidence that the whole white robe is green.
  const isolated = sample(
    (x, y) => (y < 435 ? shaded.绿[Math.floor(x / 41) % 3] : 0xe7e6dc),
    [green],
  );
  assert(!isolated.keep);
  // Two equally prominent colour families remain a rejection in deep folds.
  assert(!sample((x, y) => folded(y < 570 ? "红" : "绿")(x), [green]).keep);
});

test("同一件衣服的两片素色隔着亮部仍能互证，等面积的碎线不能", () => {
  const regions = [piece(robe, { tone: "绿" })];
  for (const width of [120, 320]) {
    const pieces = sample(
      (x) => (x < 320 || x > 680 ? 0x658655 : 0xe6e5dc),
      regions,
      undefined,
      width,
      width * 1.5,
    );
    assert.deepEqual(pieces.eligible, [0]);
    assert.equal(pieces.checks[0].folds.span, 0);
    const threads = sample(
      (x) => (x % 41 < 18 ? 0x658655 : 0xe6e5dc),
      regions,
      undefined,
      width,
      width * 1.5,
    );
    assert(!threads.keep);
  }
});

test("横卧时不能仅凭蓝色把上衣与远处的裤子拼为整袍，正面两袖可合看", () => {
  const strips = [
    [60, 420, 340, 630],
    [645, 420, 910, 630],
  ].map((p) => piece(p).polygons[0]);
  for (const polygons of [strips, strips.slice().reverse()]) {
    const make = (face) =>
      piece(robe, { wearer: { ...wearer, face }, polygons });
    const behind = piece([430, 150, 570, 345], { label: "马甲", tone: "白" });
    for (const x of [180, 790]) {
      const bad = sample(
        (x, y, i) => (i === 0 ? 0x2479b3 : 0xeeeeee),
        [make([x, 320]), behind],
        undefined,
        360,
        240,
      );
      assert(!bad.keep);
      assert.equal(bad.checks[0].reason, rejection.separated);
      assert(bad.reason.startsWith(rejection.separated));
    }
    const good = sample(0x2479b3, [make([500, 320])], undefined, 360, 240);
    assert.deepEqual(good.eligible, [0]);
  }
});
test("灰白或偏纸色的布料须有明确色相，深蓝、浅蓝仍可入选", () => {
  for (const tone of ["灰", "白", "黑"]) {
    assert.equal(reason(0xa6a7bb, [piece(robe, { tone })]), rejection.pale);
    assert.equal(reason(0x2479b3, [piece(robe, { tone })]), "");
  }
  assert.equal(reason(0x7e99a0), "");
  assert.equal(reason(0x151b27), rejection.dark);
});

function layer(label, outer, owner = 1) {
  return {
    passed: true,
    score: 99,
    recipe: Array(8).fill("石绿"),
    color: outer ? "#854e46" : "#788446",
    garment: piece(robe, {
      label,
      owner,
      wearer: { ...wearer, id: owner },
      layer: outer ? "外罩" : "主衣",
      pixels: 1000,
    }),
    frame: { displayArea: outer ? 1400 : 1100, small: false },
    fabric: {
      reasons: [],
      rank: outer ? 100 : 90,
      field: outer ? 0.2 : 0.43,
      ring: outer ? 0.56 : 0.87,
    },
  };
}
test("首选优先清楚的同人底色，不能挪给旁人、细边或未通过的题", () => {
  for (const reverse of [true, false]) {
    for (const [outer, inner] of [
      ["马甲", "上衣"],
      ["围裙", "长裙"],
    ]) {
      for (const condition of [
        "ok",
        "other",
        "tiny",
        "held",
        "small",
        "no-proof",
        "low",
      ]) {
        const a = layer(outer, true),
          b = layer(inner, false, condition === "other" ? 2 : 1);
        if (condition === "tiny") b.garment.pixels = 200;
        if (condition === "held") b.fabric.reasons = ["颜色不明"];
        if (condition === "small") b.frame.small = true;
        if (condition === "no-proof") b.passed = false;
        if (condition === "low") b.fabric.field = 0.05;
        const pair = reverse ? [b, a] : [a, b];
        preferReadable(pair);
        assert.equal(
          b.fabric.rank > a.fabric.rank,
          condition === "ok",
          inner + " " + condition,
        );
        assert.equal(!!b.fabric.basis, condition === "ok");
      }
    }
  }
});
test("跨轮核对穿着者、衣物和实色，编号不是身份，缺失和换人单列", () => {
  const a = layer("外衣", true);
  const b = layer("外袍", true, 2);
  assert(sameDress([a, b]).stable);
  assert(!sameDress([a, null]).stable);
  assert(!sameDress([a, layer("长裙", true)]).stable);
  assert(!sameDress([a, { ...b, color: "#505db3" }]).stable);
  b.garment.wearer.face = [620, 145];
  assert(!sameDress([a, b]).stable);
  b.garment.wearer.face = wearer.face;
  b.garment.polygons = piece([10, 120, 110, 500]).polygons;
  assert(!sameDress([a, b]).stable);
  assert.equal(commonCore([], []), 0);
  const ref = {
    people: [wearer],
    targets: [
      {
        person: 0,
        labels: ["外衣", "外袍"],
        tones: ["蓝"],
        polygons: a.garment.polygons,
      },
    ],
  };
  assert(specified(a.garment, ref));
  assert(!specified(b.garment, ref));
  const rows = ["a", "b", "c"].map((id, i) => ({ id, keep: i !== 0 }));
  const next = structuredClone(rows);
  next[1].keep = false;
  assert.deepEqual(stability([rows, next.reverse()]), {
    keep: ["c"],
    skip: ["a"],
    changed: ["b"],
    consistent: 2,
  });
  assert.throws(() => stability([rows, next.slice(1)]));
  assert.throws(() => stability([rows, [rows[0], rows[0], rows[2]]]));
});

test("同人罩衣两侧露出的宽袖可以留，单袖、袖口、异色和别人的罩衣都不行", () => {
  const centers = piece([320, 260, 660, 810], {
    tone: "棕",
    label: "马甲",
    layer: "外罩",
  });
  const parts = [
    [86, 335, 290, 595],
    [705, 357, 910, 610],
  ];
  const sleeves = (pieces) =>
    piece(robe, {
      tone: "绿",
      label: "衣袖",
      layer: "内搭",
      polygons: pieces.map((box) => piece(box).polygons[0]),
    });
  const colors = (x, y, i) => (i === 0 ? 0x588f73 : 0x985e4a);
  const both = sleeves(parts);
  const valid = sample(colors, [both, centers]);
  assert.deepEqual(valid.eligible, [0, 1]);
  assert.equal(valid.checked[0].label, "衣袖");
  for (const panels of [
    parts.slice(0, 1),
    [...parts.slice(0, 1), [705, 357, 715, 395]],
    [
      [45, 389, 257, 418],
      [707, 419, 924, 445],
    ],
    [
      [80, 299, 276, 479],
      [80, 376, 289, 570],
    ],
  ]) {
    assert.equal(
      sample(colors, [sleeves(panels), centers]).checks[0].reason,
      rejection.trim,
    );
  }
  const other = {
    ...centers,
    owner: 2,
    wearer: { ...wearer, id: 2, face: [770, 148] },
  };
  assert.equal(sample(colors, [both, other]).checks[0].reason, rejection.trim);
  const twoDyes = (x, y, i) => (x > 680 ? 0x993650 : colors(x, y, i));
  assert.equal(
    sample(twoDyes, [both, centers]).checks[0].reason,
    rejection.trim,
  );
});

test("横卧人物可单独复核肩旁布面，不能借远处裤腿补足上衣", () => {
  const close = [
    [70, 430, 196, 625],
    [223, 422, 367, 638],
  ].map((p) => piece(p).polygons[0]);
  const far = piece([621, 425, 910, 640]).polygons[0];
  const a = [125, 501],
    b = [291, 510],
    c = [761, 525];
  const draft = (anchors, polygons = [...close, far]) =>
    piece(robe, {
      wearer: { ...wearer, face: [210, 350] },
      description: "长罩衣",
      anchors,
      polygons,
    });
  const scene = (region, clr = 0x2175ac) =>
    sample(clr, [region], undefined, 360, 240);
  for (const polygons of [
    [...close, far],
    [far, ...close].reverse(),
    [far, ...close],
  ]) {
    const g = draft([a, b, c], polygons),
      before = structuredClone(g);
    const r = scene(g);
    assert(r.keep, r.reason);
    const [top] = r.checked;
    assert.equal(top.label, "上衣");
    assert.equal(top.modelLabel, "外袍");
    assert.equal(top.description, undefined);
    assert.deepEqual(top.anchors, [a, b]);
    assert.deepEqual(
      top.polygons,
      polygons.filter((p) => p !== far),
    );
    assert(top.screening.metrics.original < 0.06, "远端裤腿不计入面积");
    assert.deepEqual(g, before);
  }
  for (const points of [
    [b, c],
    [a, c],
    [a, [278, 320], c],
    [[25, 500], b, c],
    [],
  ]) {
    assert.equal(scene(draft(points)).reason, rejection.separated);
  }
  assert.equal(
    scene(draft([a, b, c]), (x) => (x < 200 ? 0xe0d4c9 : 0x2175ac)).reason,
    rejection.separated,
  );
  assert.equal(
    scene(draft([a, b, c]), (x) => (x < 500 ? 0x282625 : 0x2175ac)).reason,
    rejection.separated,
  );
  const conflict = draft([a, b, c]);
  conflict.wearer.disputed = true;
  assert.equal(scene(conflict).reason, rejection.none);
});

import { foldedDye } from "../studio/screening/folds.ts";

test("同一女子的内搭按手机可见布面比较，近似色和别人的衣袖仍然跳过", () => {
  for (const kind of [
    "clear",
    "plain",
    "other",
    "noisy",
    "no-gain",
    "too-little",
    "small",
  ]) {
    const a = layer("外衣", true),
      b = layer("上衣", false, kind === "other" ? 2 : 1);
    a.fabric.field = 0.37;
    a.fabric.ring = 0.53;
    b.garment.layer = kind === "plain" ? "主衣" : "内搭";
    b.garment.pixels = kind === "too-little" ? 385 : 570;
    b.fabric.field = kind === "no-gain" ? 0.35 : 0.43;
    b.fabric.ring = kind === "noisy" ? 0.77 : 0.92;
    b.frame.displayArea = kind === "small" ? 1080 : 1530;
    preferReadable([b, a]);
    assert.equal(b.fabric.rank > a.fabric.rank, kind === "clear", kind);
  }
});

test("两袖靠近时按同一行的实际轮廓区分，重叠的同一只袖子不能算两次", () => {
  const inner = piece(robe, { tone: "绿", label: "衣袖", layer: "内搭" });
  const over = piece([435, 155, 580, 905], {
    label: "马甲",
    tone: "红",
    layer: "外罩",
  });
  const a = [
    [120, 300],
    [305, 300],
    [535, 660],
    [295, 660],
  ];
  const b = [
    [455, 300],
    [710, 300],
    [930, 660],
    [675, 660],
  ];
  const width = 400,
    height = 560;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = (x * 1000) / width,
        v = (y * 1000) / height;
      data.set(
        v >= 294 && v <= 670 && u >= 115 && u <= 940
          ? [80, 140, 96, 255]
          : [219, 182, 155, 255],
        4 * (y * width + x),
      );
    }
  for (const [polygons, allowed] of [
    [[a, b], true],
    [[b, a], true],
    [[a, a], false],
    [[a, a.map(([x, y]) => [x + 20, y])], false],
  ]) {
    const checks = assess(
      { data, width, height },
      { people: [wearer], regions: [{ ...inner, polygons }, over] },
    );
    assert.equal(checks[0].reason === "", allowed, checks[0].reason);
  }
});

test("叠穿时两侧都有锚点才能围绕实测色重算，仍排除绣边和同色背景", () => {
  const { width: w, height: h } = { width: 64, height: 64 };
  const ids = Array.from({ length: w * h }, (_, i) => i);
  const dye = (hue, l, c = 0.064) => [
    l,
    c * Math.cos((hue * Math.PI) / 180),
    c * Math.sin((hue * Math.PI) / 180),
  ];
  // 45% on the green side of the family boundary, 35% very close
  // on the other side. White areas still count against total coverage.
  const source = (ratio = 0.8) => ({
    src: { width: w, height: h },
    sky: [{ v: [0.9, 0, 0] }],
    value: (i) =>
      (i % w) / w < ratio
        ? dye(
            (i % w) / w < 0.45 ? 105 : 90,
            0.38 + (0.32 * Math.floor(i / w)) / h,
          )
        : [0.8, 0.01, 0],
  });
  const get = (art, two) =>
    foldedDye(
      art,
      ids,
      ids.length,
      "绿",
      { wide: 144, high: 224 },
      "paper",
      two,
    );
  assert(!get(source(), false));
  const ok = get(source(), true);
  assert(ok && ok.base > 0.75 && ok.hue === 105);
  assert(!get(source(0.46), true));
  assert(!get({ ...source(), sky: [{ v: dye(105, 0.54) }] }, true));
});

import { opposedTint } from "../studio/screening/assess.ts";
test("淡衣复核要求半数布面显色、半数背景偏向另一侧，亮度差不能单独作证", () => {
  const blue = [0.67, -0.025, -0.018],
    warm = [0.43, 0.018, 0.021],
    gray = [0.4, 0, 0];
  const calc = (cloth, paper, center = blue) =>
    opposedTint(cloth, paper, center[1], center[2]);
  const filled = (t, n = 120) => Array(n).fill(t);
  const cloth = [...filled(blue, 78), ...filled(gray, 42)];
  assert.deepEqual(calc(cloth, filled(warm)), { inside: 0.65, opposite: 1 });
  assert.deepEqual(calc(filled(warm), filled(blue), warm), {
    inside: 1,
    opposite: 1,
  });
  assert(!calc(cloth, filled(gray)));
  assert(!calc(cloth, filled([0.39, blue[1], blue[2]])));
  assert(!calc(cloth, [...filled(warm, 58), ...filled(blue, 62)]));
  assert(!calc([...filled(blue, 42), ...filled(gray, 78)], filled(warm)));
  assert(!calc(filled(blue), filled(warm, 12)));
  assert(!calc(filled(blue), filled(warm), gray));
});

test("暗褶的第一点太深时只沿本衣底色找可用实色，近黑仍然跳过", () => {
  const { src, scene, checked } = sample((x) =>
    x < 340 ? 0x1e3b50 : 0x274f6a,
  );
  const art = painting(src, scene);
  const g = checked[0];
  assert(!g.excluded && g.screening.metrics);
  const p = {
    garment: { ...g, index: 0, pixels: 1200 },
    frame: { file: "test.png", focus: [0, 0, 180, 270], displayArea: 1250 },
    fabric: {
      support: 0.31,
      ring: 0.67,
      core: 0.72,
      interior: 1,
      overlap: 0,
      reasons: [],
    },
    cloth: {
      coverage: 0.7,
      patch: 0.68,
      contrast: 1,
      affinity: 1,
      breadth: 0.65,
      separation: 0.12,
    },
    sample: [50, 100],
    color: "#1E3B50",
    passed: true,
  };
  assert(!faithful(g, p.color));
  assert.equal(clearerSample(art, p), undefined);
  const q = clearerSample(art, p, g.screening.metrics);
  assert(q && faithful(g, q.color));
  assert.equal(q.color, "#274F6A");
  assert(q.sample[0] >= 62);
  assert.deepEqual(q.frame.localSample, q.sample);
  assert.equal(q.garment.owner, p.garment.owner);
  assert.deepEqual(q.fabric.reasons, []);
  assert.deepEqual(q.fabric.original, { sample: p.sample, color: p.color });
  assert(q.score >= 99 && q.recipe.length >= 7 && q.recipe.length <= 20);
  assert.equal(
    clearerSample(art, p, { light: 0.41, toneA: 0.04, toneB: 0.03 }),
    undefined,
  );
  assert.equal(
    clearerSample(
      art,
      { ...p, fabric: { ...p.fabric, overlap: 0.1 } },
      g.screening.metrics,
    ),
    undefined,
  );
  const tooDark = sample(0x1e3b50);
  assert.equal(tooDark.reason, rejection.dark);
  assert.equal(
    clearerSample(painting(tooDark.src, tooDark.scene), p, g.screening.metrics),
    undefined,
  );
});

test("多层衣装的主衣要有两处实色及夹在中间的同人罩衣，才可按宽袖判断", () => {
  const panel = (a, b) =>
    piece(robe, {
      label: "衣袖",
      tone: "绿",
      layer: "主衣",
      polygons: [
        [86, 335, 290, 595],
        [705, 357, 910, 610],
      ].map((box) => piece(box).polygons[0]),
      anchors: [a, b].filter(Boolean),
    });
  const covering = (box) =>
    piece(box, { tone: "棕", label: "马甲", layer: "外罩" });
  const coat = covering([320, 260, 660, 810]);
  const a = [185, 451],
    b = [810, 458];
  const colors = (x, y, i) => (i === 0 ? 0x588f73 : 0x985e4a);
  const sleeves = panel(a, b);
  assert.deepEqual(sample(colors, [sleeves, coat]).eligible, [0, 1]);
  for (const [top, other] of [
    [panel(), coat],
    [panel(a), coat],
    [panel(a, [191, 479]), coat],
    [sleeves, covering([331, 680, 658, 843])],
    [
      sleeves,
      { ...coat, owner: 2, wearer: { ...wearer, id: 2, face: [770, 148] } },
    ],
    [sleeves, { ...coat, layer: "主衣" }],
  ]) {
    assert.equal(sample(colors, [top, other]).checks[0].reason, rejection.trim);
  }
});

test("上衣已通过初筛时也比较双袖和罩衣，双袖证据与局部改取色分开", () => {
  for (const kind of ["clear", "same-side", "no-coat", "another-woman"]) {
    const top = piece(robe, {
      tone: "绿",
      label: "上衣",
      layer: "主衣",
      polygons: [
        [86, 335, 290, 595],
        [705, 357, 910, 610],
      ].map((box) => piece(box).polygons[0]),
      anchors: [[185, 451], kind === "same-side" ? [186, 484] : [810, 458]],
    });
    const center = piece([320, 260, 660, 810], {
      tone: "棕",
      label: "马甲",
      layer: "外罩",
    });
    const view = sample(
      (x, y, i) => (i === 0 ? 0x588f73 : 0x985e4a),
      kind === "no-coat" ? [top] : [top, center],
    );
    const decision = view.checks[0];
    assert.equal(decision.reason, "");
    assert(!decision.panels);
    assert.equal(
      !!decision.flanked,
      kind === "clear" || kind === "another-woman",
    );
    const a = layer("外衣", true, kind === "another-woman" ? 2 : 1),
      b = layer("上衣", false);
    b.garment.screening = decision;
    b.garment.pixels = 542;
    a.garment.pixels = 795;
    a.fabric.field = 0.367;
    a.fabric.ring = 0.571;
    b.fabric.field = 0.509;
    b.fabric.ring = 1;
    b.frame.displayArea = 1946;
    a.frame.displayArea = 1831;
    preferReadable([b, a]);
    assert.equal(b.fabric.rank > a.fabric.rank, kind === "clear", kind);
  }
});
