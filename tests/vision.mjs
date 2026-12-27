import { server, parse } from "../studio/vision.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { readFileSync } from "node:fs";
import { once } from "node:events";
assert.throws(() =>
  parse('{"regions":[{"label":"外衣","polygons":[[[1,2],[3,4],[1001,2]]]}]}'),
);
for (const fields of [
  { tone: "错" },
  { anchors: [[1002, 200]] },
  { anchors: [] },
]) {
  assert.throws(() =>
    parse(
      JSON.stringify({
        regions: [
          {
            label: "围裙",
            polygons: [
              [
                [200, 200],
                [600, 500],
                [50, 400],
              ],
            ],
            ...fields,
          },
        ],
      }),
    ),
  );
}
let n = 0;
const key = "dummy-private-key";
for (const model of [
  "gpt-4.1-mini",
  "gpt-4.1-2025-04-14",
  "openai/gpt-4.1-nano",
]) {
  assert.throws(() => server({ key, model }), /已停用/);
}
const app = server({
  key,
  send: async (url, init) => {
    assert.equal(url.href, "https://api.openai.com/v1/chat/completions");
    assert.equal(init.headers.Authorization, "Bearer " + key);
    const q = JSON.parse(init.body);
    assert.equal(q.model, "gpt-6.1-sol");
    assert.match(q.messages[0].content[0].text, /阴影/);
    assert.equal(q.max_completion_tokens, 4800);
    assert.match(
      q.messages[0].content[1].image_url.url,
      /^data:image\/jpeg;base64,/,
    );
    n++;
    if (n === 3) return new Response("bad", { status: 401 });
    const regions =
      n === 2
        ? []
        : [
            {
              owner: 1,
              layer: "主衣",
              label: "外衣",
              tone: "蓝",
              anchors: [[670, 560]],
              // Outline the blue sleeve and front of the robe. A single rectangle
              // enclosing the desk, white skirt and stool is a rejection control
              // in the screening gate, not a wearable sample.
              polygons: [
                [
                  [709, 370],
                  [794, 390],
                  [844, 423],
                  [881, 509],
                  [850, 567],
                  [775, 585],
                  [686, 571],
                  [642, 474],
                  [678, 473],
                ],
                [
                  [550, 496],
                  [578, 494],
                  [628, 556],
                  [684, 582],
                  [540, 632],
                  [510, 587],
                ],
                [
                  [695, 581],
                  [788, 576],
                  [776, 612],
                  [645, 694],
                  [571, 763],
                  [532, 846],
                  [452, 864],
                  [370, 836],
                  [394, 774],
                ],
              ],
            },
          ];
    const people = [
      { id: 1, kind: "女子", face: [604, 335], cue: "右边低头的女子" },
    ];
    const content = n === 4 ? "malformed" : JSON.stringify({ people, regions });
    if (n === 5)
      return Response.json({
        model: "gpt-4.1-mini",
        choices: [{ message: { content } }],
      });
    if (n === 6)
      return Response.json({
        model: "other",
        choices: [{ message: { content } }],
      });
    if (n === 7)
      return Response.json({ choices: [{ finish_reason: "length" }] });
    return Response.json({ choices: [{ message: { content } }] });
  },
});
app.listen(0, "127.0.0.1");
await once(app, "listening");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  const origin = "http://127.0.0.1:" + app.address().port;
  assert.equal(
    (await fetch(origin + "/segment", { method: "POST" })).status,
    403,
  );
  for (const [
    path,
    status,
    type = "image/jpeg",
    body = [255, 216],
    from = origin,
  ] of [
    ["/roles", 403],
    ["/roles?faces=", 403],
    ["/roles?faces=0,0|500,1001", 403],
    ["/roles?faces=0,0|500,500&extra=text", 403],
    ["/verify?count=1", 403],
    ["/verify?count=0", 403],
    ["/verify?count=2", 403],
    ["/verify?count=13", 403],
    ["/roles?faces=0,0|512,500", 403, "image/png"],
    ["/verify?count=2", 400, "image/png"],
    ["/roles?faces=10,30", 400, "image/jpeg", [0, 0]],
    [
      "/roles?faces=55,20",
      403,
      "image/jpeg",
      [255, 216],
      "https://example.invalid",
    ],
  ]) {
    assert.equal(
      (
        await fetch(origin + path, {
          method: "POST",
          headers: { origin: from, "content-type": type },
          body: Buffer.from(body),
        })
      ).status,
      status,
      path,
    );
  }
  assert.equal(n, 0);
  await page.goto(origin);
  assert(!(await page.content()).includes(key));
  assert.match(await page.innerText("#vision"), /gpt-6\.1-sol/);
  await page.check("#ai");
  await page.click("#demo");
  await page.waitForFunction(() => !document.querySelector("#export").disabled);
  console.log(await page.innerText("#rows"));
  assert.equal(n, 4);
  const download = page.waitForEvent("download");
  await page.click("#export");
  const zip = readFileSync(await (await download).path());
  assert(!zip.includes(key));
  const files = unzipSync(zip);
  const json = (p) => JSON.parse(strFromU8(files[p]));
  assert.equal(json("0001/analysis.json").vision.model, "gpt-6.1-sol");
  assert(strFromU8(files["report.html"]).includes("gpt-6.1-sol"));
  assert.equal(json("0001/analysis.json").parts[0].name, "衣物候选");
  assert.deepEqual(json("0001/audit.json")[0].errors, []);
  const [picked] = json("palette.json");
  assert.equal(picked.garment.label, "外衣");
  assert.equal(picked.garment.owner, 1);
  assert.equal(picked.garment.layer, "主衣");
  assert.equal(picked.garment.wearer.cue, "低头的女子");
  assert.equal(json("people.json")[0].people[0].kind, "女子");
  assert.equal(json("people.json")[0].regions[0].owner, 1);
  assert.equal(json("0001/analysis.json").vision.people[0].id, 1);
  assert.equal(await page.locator("#people details").count(), 2);
  assert.equal(
    await page
      .locator("#people .costume")
      .first()
      .locator("svg:visible")
      .count(),
    1,
  );
  await page
    .locator("#people .costume")
    .first()
    .locator("label")
    .first()
    .click();
  assert.equal(
    await page
      .locator("#people .costume")
      .first()
      .locator("svg:visible")
      .count(),
    0,
  );
  assert(strFromU8(files["report.html"]).includes("人物与衣物"));
  assert.equal(picked.garment.tone, "蓝");
  assert.deepEqual(picked.garment.anchors, [[670, 560]]);
  assert.equal(picked.visibility, undefined);
  assert.deepEqual(json("0002/analysis.json").swatches, []);
  assert.deepEqual(json("alternates.json"), []);
  assert(strFromU8(files["report.html"]).includes("AI 衣物初选"));
  assert.deepEqual(
    json("manifest.json")
      .map((m) => m.review)
      .slice(1),
    ["未识别到衣物", "视觉接口返回 401", "视觉请求失败或轮廓格式错误"],
  );
  for (let i = 0; i < 3; i++) {
    const response = await fetch(origin + "/segment", {
      method: "POST",
      headers: { origin, "content-type": "image/jpeg" },
      body: Buffer.from([255, 216]),
    });
    assert.equal(response.status, 502);
  }
  assert.equal(n, 7);
} finally {
  await browser.close();
  app.close();
}
