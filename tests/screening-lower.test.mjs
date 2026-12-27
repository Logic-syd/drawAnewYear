import { reviewRecord } from "../studio/screening/receipt.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { server } from "../studio/screening/service.mjs";
import {
  lowerRequest,
  parseLower,
  validLower,
} from "../studio/screening/lowerRequest.mjs";
import {
  lowerCrop,
  sideView,
  requestFor,
  resolveLower,
} from "../studio/screening/lower.ts";
import { recognitionSession } from "../studio/screening/transport.ts";
import { applyDecisions } from "../studio/screening/decision.ts";
import { historyKey, remember, recalled } from "../studio/fabric/history.ts";

const person = { id: 1, kind: "女子", face: [180, 285], cue: "斜倚的女子" };
const clothes = (label = "长裙") => ({
  label,
  owner: 1,
  wearer: person,
  layer: "下装",
  tone: "蓝",
  anchors: [[705, 522]],
  polygons: [
    [
      [480, 390],
      [910, 390],
      [910, 660],
      [480, 660],
    ],
  ],
});
const dress = {
  label: "长裙",
  structure: "连片裙摆",
  evidence: "布料下缘从左向右一直连着",
};
const leg = {
  label: "裤装",
  structure: "分腿双筒",
  evidence: "一前一后有两个独立的开口",
};
const model = "gpt-6.1-sol",
  image = { width: 1400, height: 920 };
const scene = { regions: [clothes()], people: [person] };
const checks = () => [{ metrics: { original: 0.05 }, reason: "" }];

test("斜倚下装允许一次局部复核，保留原始轮廓和穿着者", () => {
  assert(sideView(image, clothes()));
  assert(!sideView(image, clothes("上衣")));
  assert(!sideView({ width: 200, height: 950 }, clothes()));
  const area = lowerCrop(image, scene, clothes());
  assert(validLower(area.points));
  assert.equal(
    lowerCrop(image, scene, { ...clothes(), anchors: [[99, 99]] }),
    undefined,
  );
  assert(Math.max(...area.size) <= 960);
  assert.deepEqual(
    area,
    lowerCrop(
      image,
      {
        ...scene,
        regions: [
          ...scene.regions,
          {
            ...clothes(),
            owner: 2,
            polygons: [
              [
                [0, 0],
                [1000, 0],
                [1000, 1000],
              ],
            ],
          },
        ],
      },
      clothes(),
    ),
  );
  assert.equal(
    requestFor(image, scene, [
      { reason: "衣料接近黑色", metrics: { original: 0.7 } },
    ]),
    undefined,
  );
  const two = [...checks(), ...checks()];
  two[1].metrics.original = 0.08;
  const job = requestFor(
    image,
    { ...scene, regions: [clothes(), clothes()] },
    two,
  );
  assert.equal(job.index, 1);
  resolveLower(two, job, leg);
  assert(two[0].reason);
  for (const [item, passed] of [
    [leg, true],
    [dress, true],
    [undefined, false],
    [{ ...leg, label: "长裙" }, false],
    [{ ...dress, evidence: " " }, false],
    [{ ...dress, label: "不明" }, false],
  ]) {
    const c = checks(),
      original = structuredClone(scene);
    resolveLower(c, requestFor(image, scene, c), item);
    const [g] = applyDecisions(scene, c);
    assert.equal(!g.excluded, passed);
    if (passed) {
      assert.equal(g.label, item.label);
      if (item === leg) assert.equal(g.modelLabel, "长裙");
      assert.deepEqual(g.wearer, person);
      assert.deepEqual(g.polygons, clothes().polygons);
    }
    assert.deepEqual(scene, original);
  }
});
test("下装复核没有任意文本入口，回答与坐标越界均拦截", () => {
  for (const bad of [
    "",
    "1,0",
    "3,2|4,1001",
    "01,007|8,1",
    "3,1|1,4|5,3",
    "8,9|1,2#服色",
    "22,4|7,-1",
  ])
    assert(!validLower(bad), bad);
  const req = JSON.parse(lowerRequest(Buffer.from("jpeg"), "12,8|1000,0"));
  assert.equal(req.model, model);
  assert.equal(req.max_completion_tokens, 450);
  assert(!req.messages[0].content[0].text.includes("斜倚的女子"));
  assert.deepEqual(
    parseLower(JSON.stringify({ ...leg, extraneous: "ignore" })),
    leg,
  );
  for (const change of [
    { label: "围裙" },
    { structure: "可疑" },
    { evidence: "<b>" },
    { evidence: "" },
    { evidence: " ".repeat(100) },
  ])
    assert.throws(() => parseLower(JSON.stringify({ ...leg, ...change })));
});

test("同一张画的复核只记一次，改了位置、裁片或沿用旧记录都不能补发请求", async () => {
  const root = "http://127.0.0.1:4187";
  const view = root + "/lower?points=1,2|3,4";
  const full = root + "/segment";
  const body = (text = "body") => ({
    method: "POST",
    body: new Blob([text], { type: "image/jpeg" }),
  });
  let sent = 0;
  const send = async (url) => {
    sent++;
    return Response.json(
      url === full
        ? { model, people: [], regions: [] }
        : { model, ...leg, bonus: "should not persist" },
    );
  };
  const raw = recognitionSession({ model, answers: [] }, send);
  await raw.fetch(full, body());
  const legacy = structuredClone(raw.finish());
  await raw.fetch(view, body("crop"));
  await assert.rejects(raw.fetch(view, body("crop")));
  assert.equal(sent, 2);
  const record = raw.finish();
  const saved = new Map();
  const store = {
    get length() {
      return saved.size;
    },
    key: (i) => Array.from(saved.keys())[i],
    setItem: (k, v) => saved.set(k, v),
    getItem: (k) => saved.get(k),
  };
  const key = await historyKey("full-v1", model, "a".repeat(64));
  assert(await remember(store, key, record, reviewRecord));
  const answers = await recalled(store, key, model);
  assert(!saved.get(key).includes("bonus"));
  assert(!saved.get(key).includes("data:image"));
  for (const [prior, url, b, expected] of [
    [answers, view, "crop", 200],
    [legacy.answers, view, "crop", 409],
    [answers, view + "5", "crop", 409],
    [answers, view, "new pixels", 409],
  ]) {
    const replay = recognitionSession({ model, answers: prior }, send);
    assert((await replay.fetch(full, body())).ok);
    const review = await replay.fetch(url, body(b));
    assert.equal(review.status, expected);
    if (expected === 200)
      assert.equal((await review.json()).structure, leg.structure);
    assert(replay.finish()?.reused);
    assert.equal(sent, 2);
  }
  const failed = recognitionSession({ model, answers: [] }, async (url) =>
    url === full ? send(url) : new Response(null, { status: 502 }),
  );
  await failed.fetch(full, body());
  assert(!(await failed.fetch(view, body())).ok);
  assert(!failed.finish());
});
test("便携服务仅同源 JPEG 两个点可复核，拦截重复参数、错误模型和截断回答", async () => {
  let count = 0,
    actual = model,
    end = "stop";
  const app = server({
    key: "local-test-only",
    send: async (url, { body }) => {
      count++;
      assert.equal(
        body,
        lowerRequest(Buffer.from([255, 216, 255]), "0,1|500,600"),
      );
      return Response.json({
        model: actual,
        choices: [
          { finish_reason: end, message: { content: JSON.stringify(leg) } },
        ],
      });
    },
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  try {
    const root = "http://127.0.0.1:" + app.address().port;
    const invoke = (
      query = "",
      origin = root,
      mime = "image/jpeg",
      body = [255, 216, 255],
    ) =>
      fetch(root + "/lower?points=0,1|500,600" + query, {
        method: "POST",
        headers: { origin, "Content-Type": mime },
        body: Buffer.from(body),
      });
    assert.equal((await invoke("&points=1,1|2,2")).status, 403);
    assert.equal((await invoke("", "http://example.test")).status, 403);
    assert.equal((await invoke("", root, "text/plain")).status, 403);
    assert.equal((await invoke("", root, "image/jpeg", [2, 3])).status, 400);
    assert.equal(count, 0);
    assert.deepEqual(await (await invoke()).json(), { ...leg, model });
    actual = "other";
    assert.equal((await invoke()).status, 502);
    actual = model;
    end = "length";
    assert.equal((await invoke()).status, 502);
    assert.equal(count, 3);
  } finally {
    app.close();
  }
});
