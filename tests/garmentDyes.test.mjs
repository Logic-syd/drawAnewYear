import { test } from "node:test";
import assert from "node:assert/strict";
import { lab, pigments, strokeWindow } from "../src/core.ts";
import { hex } from "../studio/analyze.ts";
import { garmentDyes } from "../studio/garmentDyes.ts";
import { planDyes } from "../studio/palette.ts";
import { replay } from "../studio/strokeCheck.mjs";
import { frame, phoneView, prominent } from "../studio/visibility.ts";

// One source pixel per phone cell. Boxes are [left, top, width, height].
const { width, height } = frame;
function picture(background, ...patches) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [x, y, w, h, color] of [
    [0, 0, width, height, background],
    ...patches,
  ]) {
    const rgba = [...Buffer.from(color.slice(1), "hex"), 255];
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) data.set(rgba, 4 * (j * width + i));
  }
  return { width, height, data };
}

const point = (x, y) => [
  Math.round((1000 * x) / width),
  Math.round((1000 * y) / height),
];
function box(x, y, w, h) {
  return [point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h)];
}
const plan = (choices) =>
  planDyes(
    choices.map((p) => ({ ...p, folder: "01", source: "portrait.png" })),
  );

function verify(src, choice) {
  const [x, y] = choice.sample;
  assert.equal(hex(src.data, 4 * (y * width + x)), choice.color);
  assert(
    choice.recipe.length >= strokeWindow.min &&
      choice.recipe.length <= strokeWindow.max,
  );
  const result = replay(
    choice,
    choice.recipe.map((name) => [pigments.indexOf(name), false]),
  );
  assert.equal(result.rating, choice.score);
  assert(result.rating >= 99);
}

const apron = { label: "围裙", tone: "绿", polygons: [box(40, 60, 30, 30)] };
test("green cloth includes highlights and a deep fold even when the sampled shade is fragmented", () => {
  const src = picture(
    "#D1BE97",
    [40, 60, 30, 30, "#79A773"],
    [45, 60, 20, 30, "#638A5D"],
    [54, 60, 2, 30, "#141414"],
  );
  const choices = garmentDyes(src, [
    { ...apron, anchors: [point(42, 73), point(49, 72)] },
  ]);
  const [choice] = plan(choices);
  assert.equal(choice.garment.pixels, 30 * 30);
  assert.equal(choice.color, "#638A5D");
  const shade = phoneView(src)(lab(choice.color))(choice.sample);
  assert(!prominent(shade));
  verify(src, choice);
});

test("a gold robe against an identical ground counts only its two visible panels", () => {
  const src = picture("#B48047");
  const robe = {
    label: "外袍",
    tone: "黄",
    polygons: [box(20, 40, 35, 100), box(75, 40, 35, 100)],
  };
  const [choice] = plan(garmentDyes(src, [robe]));
  assert.equal(choice.garment.pixels, 2 * 35 * 100);
  assert.equal(choice.color, "#B48047");
  const [x, y] = choice.sample;
  assert(y >= 40 && y < 140 && ((x >= 20 && x < 55) || (x >= 75 && x < 110)));
  assert(phoneView(src)(lab(choice.color))(choice.sample).background);
  verify(src, choice);
});

test("missing or misplaced clothing never falls back to a large color outside the garment", () => {
  const src = picture("#638A5D", [40, 60, 30, 30, "#B48047"]);
  assert.deepEqual(garmentDyes(src, []), []);
  assert.deepEqual(garmentDyes(src, [apron]), []);
});

test("a green apron and a red skirt both yield playable candidates in the same picture", () => {
  const src = picture(
    "#D1BE97",
    [40, 60, 30, 30, "#79A773"],
    [40, 90, 30, 30, "#AB5969"],
  );
  const skirt = { label: "长裙", tone: "红", polygons: [box(40, 90, 30, 30)] };
  const choices = garmentDyes(src, [apron, skirt]);
  assert.deepEqual(
    choices.map((p) => [p.garment.label, p.color]),
    [
      ["围裙", "#79A773"],
      ["长裙", "#AB5969"],
    ],
  );
  for (const p of choices) {
    verify(src, p);
    assert.equal(plan([p]).length, 1);
  }
  assert.equal(plan(choices).length, 1);
});

test("a minority shaded panel stays eligible when the brighter main tone is unplayable", () => {
  const src = picture(
    "#D1BE97",
    [40, 60, 30, 30, "#00FF00"],
    [57, 60, 10, 30, "#638A5D"],
  );
  const [shaded] = plan(garmentDyes(src, [apron]));
  assert.equal(shaded.garment.pixels, 900);
  assert.equal(shaded.color, "#638A5D");
  assert(shaded.sample[0] >= 57 && shaded.sample[0] < 67);
  verify(src, shaded);
});

test("pale green cloth described as 青 wins over the narrow blue edging", () => {
  const src = picture(
    "#DACAA3",
    [40, 60, 30, 30, "#BCBEAF"],
    [40, 60, 2, 30, "#6599AA"],
  );
  const [choice] = garmentDyes(src, [
    { ...apron, tone: "青", anchors: [point(55, 75)] },
  ]);
  assert.equal(choice.color, "#BCBEAF");
  assert(choice.sample[0] >= 42);
  verify(src, choice);
});
test("gold embroidery does not displace the blue ground of a robe", () => {
  const gold = Array.from({ length: 6 }, (_, i) => [
    40 + 5 * i,
    60,
    3,
    30,
    "#B48047",
  ]);
  const src = picture("#D1BE97", [40, 60, 30, 30, "#1D4567"], ...gold);
  const [choice] = garmentDyes(src, [
    { ...apron, label: "外袍", tone: "蓝", anchors: [point(56, 76)] },
  ]);
  assert.equal(choice.color, "#1D4567");
  assert.equal(choice.garment.pixels, 900);
  verify(src, choice);
});
test("a supported reference area can recover the lit sleeve, but a tiny highlight cannot bias the cloth", () => {
  const garment = { ...apron, tone: "黄", anchors: [point(46, 70)] };
  for (const [w, expected] of [
    [11, "#B99559"],
    [3, "#976B32"],
  ]) {
    const src = picture(
      "#D1BE97",
      [40, 60, 30, 30, "#976B32"],
      [45, 60, w, 30, "#B99559"],
    );
    const [choice] = garmentDyes(src, [garment]);
    assert.equal(choice.color, expected);
    verify(src, choice);
  }
});
