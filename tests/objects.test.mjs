import test from "node:test";
import assert from "node:assert/strict";
import { rank, shortlist } from "../studio/objects/shortlist.mjs";
import { measure } from "../studio/objects/measure.mjs";
import { steps, visionRequest } from "../studio/objects/vision.mjs";
import { price, recognizer } from "../studio/objects/recognize.mjs";
import { unpack, asJson } from "../studio/objects/batch.mjs";
import { zipSync } from "fflate";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const screen = {
  identity: 2,
  size: 3,
  tone: 2,
  clear: 2,
  kind: "桌案",
  name: "中间的桌子",
  reason: "桌腿与桌面清楚",
};
function panel(opts = {}) {
  return {
    kind: "桌案",
    name: "桌子",
    face: "桌面",
    tone: "绿色",
    box: [100, 100, 900, 900],
    parts: [[100, 100, 900, 100, 900, 500, 100, 500]],
    holes: [],
    pins: [
      [220, 300],
      [780, 300],
    ],
    ...opts,
  };
}
const green = [36, 109, 66];
const image = (paint = () => green, width = 200, height = 200) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data.set([...paint(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
};

test("选画要求两次都有结构和实面证据，少选不补，改名或乱序不改结果", () => {
  for (const s of [
    { kind: "其他摆设" },
    { clear: 0 },
    { tone: 0 },
    { identity: 1 },
    { size: 1 },
  ])
    assert.equal(rank({ ...screen, ...s }), 0);
  const a = { sha: "b", screen, structure: screen },
    b = { ...a, sha: "a", title: "无家具" };
  const rows = [
    a,
    b,
    { ...a, structure: null },
    { ...b, structure: { ...screen, identity: 0 } },
  ];
  assert.deepEqual(shortlist(rows, 10), [b, a]);
  assert.deepEqual(shortlist(rows.reverse(), 1), [b]);
  assert.throws(() => shortlist(rows, 0));
});
test("两次筛选与定位的输入独立，拒绝无效几何和模型臆造的颜色答案", () => {
  const requests = Object.keys(steps).map((s) =>
    visionRequest(s, Buffer.from("preview")),
  );
  assert.equal(new Set(requests).size, 3);
  const parse = (item) => steps.detail.parse({ note: "画面", items: [item] });
  assert.deepEqual(parse({ ...panel(), hex: "#AB0000" }).items, [panel()]);
  for (const change of [
    { box: [60, 0, 50, 5] },
    { kind: "花瓶" },
    { parts: [[1, 2, 3, 4, 5, 6, 7]] },
    {
      pins: [
        [1001, 500],
        [2, 5],
      ],
    },
    { holes: [[1, 2, 3, 4, NaN, 6]] },
  ])
    assert.throws(() => parse(panel(change)));
});
test("只计有内点的同一实面，扣除同色遮挡、无内点的同色块、背景和框内空地", () => {
  const item = panel({
    parts: [
      ...panel().parts,
      ...panel().parts,
      [100, 700, 400, 700, 400, 800, 100, 800],
    ],
    holes: [
      [400, 100, 600, 100, 600, 500, 400, 500],
      [400, 150, 500, 150, 500, 250, 400, 250],
    ],
  });
  const result = measure(image(), item);
  assert.equal(result.metrics.area, 120 * 80);
  assert.equal(result.decision, "full");
  assert.deepEqual(result.sample.rgb, green);
  assert.equal(result.mask[100 + 60 * 200], 0);
  assert.equal(result.mask[50 + 150 * 200], 0);
  assert.equal(result.mask[20 + 180 * 200], 0);
  assert.equal(result.mask[result.sample.x + result.sample.y * 200], 1);
});
test("保留有明暗的木面，挡住的另一件异色不补面积", () => {
  const r = measure(
    image((x) =>
      x < 60 ? [158, 96, 44] : x < 120 ? [183, 111, 59] : [46, 81, 170],
    ),
    panel({
      pins: [
        [220, 250],
        [380, 400],
      ],
    }),
  );
  assert.equal(r.decision, "full");
  assert.equal(r.metrics.area, 100 * 80);
  assert.ok(r.sample.x < 120);
});
test("实色方块边长含偶数，贴边、转向、缩放和遮挡都按实际厚度判定", () => {
  for (const [size, edge] of [
    [100, 7],
    [100, 8],
    [100, 9],
    [320, 16],
  ]) {
    for (const vertical of [false, true]) {
      const thickness = (1000 * edge) / size;
      const w = vertical ? thickness : 1000;
      const h = vertical ? 1000 : thickness;
      const r = measure(
        image(undefined, size, size),
        panel({
          box: [0, 0, 1000, 1000],
          parts: [[0, 0, w, 0, w, h, 0, h]],
          pins: [
            [w / 4, h / 4],
            [w / 2, h / 2],
          ],
        }),
      );
      const pixels = edge * Math.min(1, 160 / size);
      assert.equal(r.metrics.diameter, pixels);
      assert.equal(r.decision, pixels >= 8 ? "full" : "hold");
      if (pixels >= 8) {
        const center = vertical ? r.sample.x : r.sample.y;
        assert.ok(Math.abs(center + 0.5 - edge / 2) <= 0.5);
      }
    }
  }
  const square = panel({
    box: [0, 0, 1000, 1000],
    parts: [[0, 0, 200, 0, 200, 200, 0, 200]],
    pins: [
      [50, 50],
      [150, 150],
    ],
  });
  const source = image(undefined, 40, 40);
  assert.equal(measure(source, square).decision, "full");
  square.holes = [[0, 0, 25, 0, 25, 25, 0, 25]];
  const clipped = measure(source, square);
  assert.equal(clipped.metrics.diameter, 7);
  assert.equal(clipped.decision, "hold");
});
test("完整家具之外不放大，窄条、极小面、灰黑、无内点不能通过", () => {
  const small = panel({
    box: [0, 0, 200, 200],
    parts: [[0, 0, 140, 0, 140, 140, 0, 140]],
    pins: [
      [20, 10],
      [100, 100],
    ],
  });
  const r = measure(image(), small);
  assert.equal(r.decision, "local");
  assert.ok(r.metrics.view.width >= 200 / 2.2);
  assert.equal(
    measure(image(), { ...small, box: [0, 0, 1000, 1000] }).decision,
    "hold",
  );
  const tiny = panel({
    parts: [[100, 100, 180, 100, 180, 180, 100, 180]],
    pins: [
      [150, 120],
      [110, 150],
    ],
  });
  assert.equal(measure(image(), tiny).decision, "hold");
  const narrow = panel({
    parts: [[100, 100, 900, 100, 900, 140, 100, 140]],
    pins: [
      [130, 120],
      [850, 120],
    ],
  });
  assert.match(measure(image(), narrow).reason, /宽/);
  for (const color of [
    [30, 30, 30],
    [128, 128, 128],
    [244, 243, 240],
  ])
    assert.equal(
      measure(
        image(() => color),
        panel(),
      ).decision,
      "hold",
    );
  assert.equal(
    measure(
      image(),
      panel({
        pins: [
          [0, 0],
          [1000, 1000],
        ],
      }),
    ).metrics.area,
    0,
  );
});
test("只把本地图片送识别，同请求合并，已用额度和缓存按阶段隔离", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "objects-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const usage = {
    prompt_tokens: 120,
    completion_tokens: 100,
    prompt_tokens_details: { cached_tokens: 30, cache_write_tokens: 10 },
  };
  const calls = [];
  const send = async (url, params) => {
    calls.push(url);
    const input = JSON.parse(params.body);
    assert.equal(params.redirect, "error");
    assert.equal(input.model, "gpt-6.1-sol");
    assert.equal(input.messages[0].content.length, 2);
    assert.match(input.messages[0].content[0].text, /JSON/);
    return Response.json({
      usage,
      model: input.model,
      choices: [
        { finish_reason: "stop", message: { content: JSON.stringify(screen) } },
      ],
    });
  };
  const b = Buffer.from("content");
  const recognize = recognizer({
    directory,
    budget: 1,
    key: "hidden-key",
    send,
  });
  const [a, d] = await Promise.all([
    recognize("screen", b),
    recognize("screen", b),
  ]);
  assert.deepEqual(a.result, d.result);
  assert.equal(calls.length, 1);
  assert.equal(calls[0], "https://api.openai.com/v1/chat/completions");
  assert.ok(Math.abs(a.spent - price(usage)) < 1e-10);
  const offline = recognizer({ directory, send });
  assert.equal((await offline("screen", b)).cached, true);
  await assert.rejects(offline("structure", b), /只读缓存/);
  await assert.rejects(offline("screen", Buffer.from("new")), /只读缓存/);
  await recognize("structure", b);
  assert.equal(calls.length, 2);
  assert.equal(readdirSync(directory).length, 2);
  for (const f of readdirSync(directory))
    assert.doesNotMatch(
      readFileSync(join(directory, f), "utf8"),
      /hidden-key|data:image/,
    );
});
test("没有预算、并发超额、返回模型不符或用量缺失都不继续发请求", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "objects-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.equal(
    price({
      prompt_tokens: 9,
      completion_tokens: 2,
      prompt_tokens_details: { cached_tokens: 20 },
    }),
    null,
  );
  const jpeg = Buffer.from("sample");
  let n = 0;
  const opts = {
    directory,
    key: "key",
    send: async () => {
      n++;
      return Response.json({ model: "unknown" });
    },
  };
  assert.throws(() => recognizer({ ...opts, budget: 5.01 }));
  const restricted = recognizer({ ...opts, budget: 0.001 });
  await assert.rejects(restricted("detail", jpeg), /预算/);
  assert.equal(n, 0);
  const limited = recognizer({ ...opts, budget: 0.047 });
  const first = limited("screen", jpeg);
  const second = limited("structure", jpeg);
  await Promise.all([
    assert.rejects(first, /核实模型/),
    assert.rejects(second, /预算/),
  ]);
  await assert.rejects(limited("screen", jpeg), /暂停新请求/);
  assert.equal(n, 1);
  assert.deepEqual(readdirSync(directory), []);
});
test("压缩包隔离文件名和元数据，拒绝过量文件，数据不含二进制和人物题库字段", async () => {
  const files = await unpack([
    new File(
      [
        zipSync({
          "aa/原图.jpg": new Uint8Array([9]),
          "__MACOSX/._原图.jpg": new Uint8Array([8]),
          "文本.txt": new Uint8Array(),
        }),
      ],
      "a.zip",
    ),
  ]);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, "原图.jpg");
  await assert.rejects(unpack(Array(201).fill(files[0])), /最多/);
  const row = {
    sha: "abc",
    title: "画",
    file: files[0],
    thumb: "data:image/jpeg",
    detail: { photo: "test", results: [{ overlay: "mask" }] },
  };
  assert.doesNotMatch(
    asJson({ rows: [row], selected: [row] }),
    /原图|data:image|overlay|recipe|garment|question/,
  );
});
test("按固定输入回放 92 幅选画，三幅正例和七幅对照均符合开发约定", async () => {
  const { createHash } = await import("node:crypto");
  const { model } = await import("../studio/objects/vision.mjs");
  const fixtures = JSON.parse(
    readFileSync(new URL("./objects/records.json", import.meta.url)),
  );
  const protocol = JSON.parse(
    readFileSync(new URL("./objects/protocol.json", import.meta.url)),
  );
  assert.equal(fixtures.model, model);
  for (const [name, step] of Object.entries(steps))
    assert.equal(
      createHash("sha256").update(step.prompt).digest("hex"),
      fixtures.stages[name],
    );
  const { rows } = fixtures;
  assert.equal(new Set(rows.map((r) => r.sha)).size, protocol.pool);
  assert.equal(rows.filter((r) => r.structure).length, 41);
  const measuredIds = rows.filter((r) => r.detail).map((r) => r.id);
  assert.deepEqual(
    measuredIds.sort(),
    [
      ...fixtures.selected,
      ...Object.keys(protocol.negativeControls),
      ...fixtures.supplement,
    ].sort(),
  );
  for (const row of rows) {
    assert.equal(!!row.structure, !!rank(row.screen));
    if (row.detail)
      assert.deepEqual(steps.detail.parse(row.detail), row.detail);
  }
  const picked = shortlist(rows, protocol.limit).map((r) => r.id);
  assert.deepEqual(picked, fixtures.selected);
  const remaining = rows.filter((r) => !picked.includes(r.id));
  assert.deepEqual(
    shortlist(remaining, fixtures.supplement.length).map((r) => r.id),
    fixtures.supplement,
  );
  assert.deepEqual(
    shortlist([...rows].reverse(), protocol.limit).map((r) => r.id),
    picked,
  );
  const hits = (controls) =>
    Object.keys(controls).filter((id) => picked.includes(id)).length;
  assert.ok(
    hits(protocol.positiveControls) >=
      protocol.criteria.minPositiveControlsShortlisted,
  );
  assert.ok(
    hits(protocol.negativeControls) <=
      protocol.criteria.maxNegativeControlsShortlisted,
  );
});
test("一个重复内点不算证据，极低分辨率和隔着窄空隙的近色块不能放大补面积", () => {
  const duplicate = panel({
    pins: [
      [220, 300],
      [220, 300],
    ],
  });
  assert.equal(measure(image(), duplicate).decision, "hold");
  assert.equal(
    measure(
      image(() => green, 9, 9),
      panel(),
    ).decision,
    "hold",
  );
  const slit = panel({
    holes: [[400, 100, 405, 100, 405, 500, 400, 500]],
    pins: [
      [393, 200],
      [390, 400],
    ],
  });
  const result = measure(image(), slit);
  assert.equal(result.metrics.area, 60 * 80);
});
