import { test } from "node:test";
import assert from "node:assert/strict";
import { Game, score, pigments, lab } from "../src/core.ts";
import { order } from "../src/mama.ts";
import { prominent, phoneView } from "../studio/visibility.ts";
import { planDyes, planPalette, recipeOverlap } from "../studio/palette.ts";
import { reviewDyes } from "../studio/wardrobe.ts";
import { swatches } from "../studio/swatches.ts";
import { solution, hex } from "../studio/analyze.ts";

function target(folder, color) {
  const { steps, color: mixed, score } = solution(color);
  return {
    folder,
    source: folder + ".jpg",
    color,
    recipe: steps.map((i) => pigments[i]),
    mixed,
    score,
    passed: score >= 99,
  };
}
const cloak = { ...target("01", order.parts[0].color), opening: true };

test("a near-red from a different work is skipped in favor of a different accent", () => {
  const similar = target("25", "#A4543D");
  const accent = target("25", "#84A771");
  assert(similar.passed && accent.passed);
  assert.deepEqual(planPalette([similar, cloak]), [cloak]);
  assert.deepEqual(planPalette([similar, cloak, accent]), [cloak, accent]);
  assert.deepEqual(planPalette([cloak, { ...accent, score: 98.9 }]), [cloak]);
  assert.deepEqual(planPalette([cloak, { ...accent, folder: "01" }]), [cloak]);
});

test("pigment overlap ignores order and scaled recipes", () => {
  assert.equal(
    recipeOverlap(["朱砂", "藤黄"], ["藤黄", "藤黄", "朱砂", "朱砂"]),
    1,
  );
  const a = target("06", "#98919E"),
    b = target("08", "#779097");
  assert(recipeOverlap(a.recipe, b.recipe) > 0.88);
  assert.equal(planPalette([a, b]).length, 1);
  const yellow = target("09", "#E6C24D");
  // Deliberately change just the recipe to isolate the overlap filter from color.
  assert.deepEqual(
    planPalette([cloak, { ...yellow, recipe: cloak.recipe.toReversed() }]),
    [cloak],
  );
});

test("one choice per painting, extra separation between adjacent levels, stable import order", () => {
  const bright = target("06", "#E1C14E"),
    dark = target("14", "#1A4871"),
    green = target("04", "#84A771"),
    flower = target("22", "#D69F9F");
  const entries = [cloak, bright, dark, green, flower];
  assert.deepEqual(planPalette(entries.toReversed()), entries);
  // Red and pink are too close in hue to follow each other, even though
  // both can coexist when spread out in this deck.
  assert.deepEqual(planPalette([cloak, flower]), [cloak]);
  const duplicate = { ...bright, folder: "99" };
  assert.deepEqual(planPalette([duplicate, ...entries]), entries);
  assert.deepEqual(planPalette([]), []);
});

test("small accessories remain available in the analysis but never lead dye questions", () => {
  const width = 140,
    height = 100,
    data = new Uint8ClampedArray(width * height * 4);
  const source = { width, height, data };
  for (let i = 0; i < data.length; i += 4) data.set([230, 230, 230, 255], i);
  data.set([230, 194, 77, 255], 4 * (24 * width + 32));
  assert.deepEqual(swatches(source), []);
  for (let y = 44; y < 54; y++)
    for (let x = 71; x < 81; x++)
      data.set([215, 154, 155, 255], 4 * (y * width + x));
  const results = swatches(source);
  assert.equal(results.length, 1);
  const [p] = results;
  const [x, y] = p.sample;
  assert.equal(p.color, "#D79A9B");
  assert(!prominent(p.visibility));
  assert.deepEqual(
    planDyes([{ ...p, folder: "12", source: "flowers.jpg" }]),
    [],
  );
  assert.equal(hex(data, 4 * (width * y + x)), p.color);
  const game = new Game();
  for (const name of p.recipe) game.add(pigments.indexOf(name));
  assert.equal(game.mixed, p.mixed);
  assert.equal(score(p.color, game.mixed), p.score);
  assert(p.score >= 99);
});

test("妈妈的新衣 keeps the reviewed hair ornament tied to its source, even with a similar yellow", () => {
  const yellow = { ...target("06", "#E1C14E"), sample: [280, 520] };
  const pants = { ...target("09", "#E6C24D"), sample: [161, 1135] };
  const [hair] = reviewDyes("画作/06-双美赏蝶.jpg", [867, 1440], [yellow]);
  const [skipped] = reviewDyes("09-早生贵子.jpg", [812, 1440], [pants]);
  assert.equal(hair.subject.title, "明黄发饰");
  assert.equal(hair.score, 99);
  assert.deepEqual(planPalette([cloak, skipped, hair]), [cloak, hair]);
  assert.deepEqual(planPalette([skipped]), []);
  for (const [name, size, swatch] of [
    ["其它画.jpg", [867, 1440], yellow],
    ["双美赏蝶.jpg", [867, 1440], { ...yellow, sample: [280, 521] }],
    ["双美赏蝶.jpg", [867, 1440], { ...yellow, color: pants.color }],
    ["双美赏蝶.jpg", [867, 1300], yellow],
  ])
    assert.equal(reviewDyes(name, size, [swatch])[0].subject, undefined);
});

function cloth(scale, blocks) {
  const width = 137 * scale,
    height = 210 * scale;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([242, 242, 242, 255], i);
  for (const [x, y, w, h, rgb] of blocks) {
    for (let i = y * scale; i < (y + h) * scale; i++)
      for (let j = x * scale; j < (x + w) * scale; j++)
        data.set([...(rgb ?? [215, 154, 155]), 255], 4 * (i * width + j));
  }
  return { width, height, data };
}

test("phone visibility bridges fine folds, ignores dispersed motifs and rejects narrow trim", () => {
  const tone = lab("#D79A9B");
  for (const z of [1, 3]) {
    const src = cloth(z, [
      [25, 42, 18, 40],
      [44, 42, 18, 40, [192, 133, 134]],
      [84, 30, 6, 170],
    ]);
    const measure = phoneView(src)(tone);
    const robe = measure([35 * z, 60 * z]);
    assert.equal(robe.pixels, 1440);
    assert(prominent(robe));
    const trim = measure([87 * z, 80 * z]);
    assert(trim.areaPercent > 3 && !prominent(trim));
    const dots = cloth(
      z,
      Array.from({ length: 25 }, (_, n) => [
        10 + 20 * (n % 5),
        10 + 20 * Math.floor(n / 5),
        9,
        9,
      ]),
    );
    const one = phoneView(dots)(tone)([14 * z, 14 * z]);
    assert.equal(one.pixels, 81);
    assert(!prominent(one));
    assert(
      !prominent(
        phoneView(src, [0, 0, 60 * z, 90 * z])(tone)([87 * z, 80 * z]),
      ),
    );
  }
});

test("same color may repeat across works without displacing a larger garment", () => {
  const src = cloth(1, [
    [8, 7, 9, 9],
    [26, 100, 54, 51],
    [110, 42, 16, 15, [223, 194, 87]],
  ]);
  const [dress] = swatches(src);
  assert.equal(dress.color, "#D79A9B");
  assert(prominent(dress.visibility));
  assert(dress.sample[1] >= 100);
  const a = { ...dress, source: "a", folder: "01" },
    b = { ...dress, source: "b", folder: "02" };
  const alternative = {
    ...b,
    color: "#DFC257",
    visibility: { ...b.visibility, areaPercent: 4 },
  };
  const third = { ...alternative, source: "c", folder: "03" };
  assert.deepEqual(planDyes([third, b, a, alternative]), [a, third, b]);
  assert.deepEqual(planDyes([a, alternative, b, third]), [a, third, b]);
  assert.deepEqual(
    planDyes([{ ...b, subject: { title: null, location: "童子的裤脚" } }]),
    [],
  );
  const paper = cloth(1, [[0, 0, 137, 210]]);
  assert(!prominent(phoneView(paper)(lab(dress.color))([60, 60])));
});
