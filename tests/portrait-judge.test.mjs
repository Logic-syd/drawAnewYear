import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { judgeRequests, parseJudgment } from "../studio/portrait/judge.mjs";
const chromium = process.env.CHROME || "/usr/bin/chromium";
test(
  "独立验题请求仅含当题两次取景，顺序变化不影响缓存",
  { skip: !existsSync(chromium) && "需要本地 Chromium" },
  async () => {
    const data =
      "data:image/jpeg;base64," +
      readFileSync(new URL("../cloak/art/apron.jpg", import.meta.url)).toString(
        "base64",
      );
    const bundle = {
      instructions: "验题",
      images: { painting: data },
      cases: [
        {
          id: "case1",
          image: "painting",
          sample: [520, 530],
          focus: [280, 140, 500, 680],
          prompt: "绿色围裙",
          reason: "不应泄露",
        },
        {
          id: "case2",
          image: "painting",
          sample: [550, 655],
          focus: [280, 140, 500, 680],
          prompt: "玫红长裙",
        },
      ],
    };
    const [one, two] = await judgeRequests(bundle);
    const switched = await judgeRequests({
      ...bundle,
      cases: bundle.cases.toReversed(),
    });
    assert.equal(switched[1].body, one.body);
    assert.equal(switched[0].body, two.body);
    const body = JSON.parse(one.body);
    assert.equal(body.model, "gpt-6.1-sol");
    assert.equal(body.max_completion_tokens, 1000);
    assert.equal(body.response_format.type, "json_object");
    assert.equal(body.messages.length, 1);
    const [prompt, plain, pinned] = body.messages[0].content;
    assert(prompt.text.includes("case1") && prompt.text.includes("绿色围裙"));
    assert(!one.body.includes("玫红长裙") && !one.body.includes("不应泄露"));
    assert.match(plain.image_url.url, /^data:image\/jpeg;base64,/);
    assert.match(pinned.image_url.url, /^data:image\/jpeg;base64,/);
    assert.notEqual(plain.image_url.url, pinned.image_url.url);
    const other = JSON.parse(two.body).messages[0].content;
    assert.equal(plain.image_url.url, other[1].image_url.url);
    assert.notEqual(pinned.image_url.url, other[2].image_url.url);
  },
);
test("独立验题只认当前编号与明确结论", () => {
  for (const decision of ["pass", "reject", "review"])
    assert.deepEqual(
      parseJudgment("a", JSON.stringify({ id: "a", decision, note: "不保留" })),
      { id: "a", decision },
    );
  for (const input of [
    "",
    "null",
    "[]",
    "{}",
    "text",
    '{"id":"b","decision":"pass"}',
    '{"id":"a","decision":"maybe"}',
  ])
    assert.throws(() => parseJudgment("a", input));
});
