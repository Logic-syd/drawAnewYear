import assert from "node:assert/strict";
import { test } from "node:test";
import { questionAlbum } from "../studio/fabric/album.ts";
const base = {
  source: "05-丹青/原图.jpg",
  folder: "0004",
  frame: {
    prompt: "左边女子身上的上衣",
    focus: [113, 225, 370, 629],
    file: "0004/frames/2.png",
    localSample: [151, 299],
  },
  color: "#115544",
  recipe: ["石绿", "朱砂", "石绿", "花青", "花青", "朱砂", "石绿"],
  score: 99.1,
};
test("工坊看图目录 · 原图文件沿用上层画名，白圈按框内的像素中心定位，答案可单独隐藏", () => {
  const html = questionAlbum("", [base]);
  assert(html.includes("<h3>05-丹青</h3>"));
  assert(html.includes('src="0004/frames/2.png"'));
  assert(html.includes('cx="151.5" cy="299.5"'));
  assert(html.includes("轻点 7 笔，契合度 99.1%"));
  assert(html.includes("石绿 × 3　朱砂 × 2　花青 × 2"));
  assert.match(html, /隐藏答案[^]*隐藏白圈/);
  assert(!html.includes("同画备选"));
});
test("工坊看图目录 · 不把文件名、画名和题干当成页面代码，拒绝无效色值、题图或越界的落点", () => {
  const malicious = '<script src="bad"><img src="bad">';
  const a = questionAlbum("", [
    {
      ...base,
      source: malicious + ".png",
      frame: { ...base.frame, prompt: malicious },
    },
  ]);
  assert(!a.includes("<script"));
  assert.equal(a.match(/<img /g).length, 1);
  assert(!a.includes(malicious));
  assert(a.includes("&lt;script"));
  assert.throws(() =>
    questionAlbum("", [{ ...base, color: "red;display:none" }]),
  );
  for (const file of [
    "../0004/image.png",
    "0004/../image.png",
    "0031/image.png",
    "https://example.com/a.png",
  ])
    assert.throws(() =>
      questionAlbum("", [{ ...base, frame: { ...base.frame, file } }]),
    );
  for (const localSample of [[370, 1], [-1, 4], [12, 629], [1.5, 2], null])
    assert.throws(() =>
      questionAlbum("", [{ ...base, frame: { ...base.frame, localSample } }]),
    );
});
test("工坊看图目录 · 同一幅画的不同衣物各自保留题号，分文件夹读图", () => {
  const html = questionAlbum(
    "",
    [{ ...base, artworkId: "L90", title: "仕女" }],
    [1, 2].map((n) => ({
      ...base,
      artworkId: "L91",
      title: "仕女图",
      questionId: "L91-" + n,
    })),
  );
  assert(html.includes("1 幅已经出过题的画，还能再找出 2 件衣物"));
  assert(
    html.includes('data-question="L91-1"') &&
      html.includes('data-question="L91-2"'),
  );
  assert(html.includes('src="新增画作/0004/frames/2.png"'));
  assert(html.includes('src="同画备选/0004/frames/2.png"'));
});
