import { test } from "node:test";
import assert from "node:assert/strict";
import { read } from "../studio/portrait/cache.mjs";
import { corroborate } from "../studio/fabric/panels.mjs";
import { verifyHashList } from "../studio/fabric/protocol.mjs";
const { circle } = read("tests/fabric/panels-protocol.json");
function image(paint) {
  const src = {
    width: 200,
    height: 200,
    data: new Uint8ClampedArray(200 * 200 * 4),
  };
  for (let y = 0; y < 200; y++)
    for (let x = 0; x < 200; x++) {
      src.data.set(
        paint(x, y) ? [191, 111, 102, 255] : [76, 87, 82, 255],
        4 * (x + y * 200),
      );
    }
  return src;
}
const block = (left, top, right, bottom) => [
  [left, top],
  [right, top],
  [right, bottom],
  [left, bottom],
];
const garment = { owner: 1, polygons: [block(100, 100, 900, 900)] };
const dense = "纹样密，底色较零碎";
const subject = {
  frame: { focus: [12, 12, 175, 175] },
  sample: [100, 100],
  garment,
  color: "#BF6F66",
  fabric: { reasons: [dense] },
};
test("密纹诊断 · 分离的底色可以互证，只有补点通过，实际取色点和白圈不改", () => {
  verifyHashList("panels");
  const src = image(
    (x) =>
      (x >= 23 && x <= 57) || (x >= 93 && x <= 109) || (x >= 144 && x <= 159),
  );
  const snapshot = structuredClone(subject);
  const evidence = corroborate(src, [garment], subject, circle);
  assert(evidence.pass && evidence.panels.length === 2);
  assert.deepEqual(subject, snapshot);
  const points = [evidence.first, ...evidence.panels].map((p) => p.point);
  for (const [i, p] of points.entries())
    for (const q of points.slice(i + 1)) {
      assert(Math.hypot(p[0] - q[0], p[1] - q[1]) >= evidence.apart - 0.0001);
    }
});
test("密纹诊断 · 错人、衣边、孤立绣点或其他风险不因局部同色而通过", () => {
  const plain = image(() => true);
  const pass = (r, g = subject, s = plain) => corroborate(s, r, g, circle).pass;
  assert(!pass([garment], { ...subject, sample: [30, 20] }));
  assert(!pass([garment, { ...garment, owner: 2 }]));
  assert(
    !pass(
      [garment],
      subject,
      image((x, y) => Math.hypot(x - 100, y - 100) < 13),
    ),
  );
  assert(
    !pass(
      [garment],
      subject,
      image(
        (x, y) => Math.hypot(x - 100, y - 100) > 6 || (x === 100 && y === 100),
      ),
    ),
  );
  assert(
    !pass([garment], {
      ...subject,
      fabric: { reasons: [dense, "衣色和周围画色太接近"] },
    }),
  );
  assert(
    !pass([garment], {
      ...subject,
      fabric: { reasons: ["白圈内混入了较多其他颜色"] },
    }),
  );
  assert(!pass([garment], { ...subject, frame: { focus: [0, 0, 50, 50] } }));
});
