// Independent oracle: draw the actual order and read pixels inside its ring.
// No game code receives a colour correction, an answer key or test labels.
import { installOrderReader } from "./oracle.mjs";
import { unzipSync } from "fflate";
import { enumerate } from "../../../mixing/decks.mjs";
import assert from "node:assert/strict";
import { readFileSync as read, writeFileSync, mkdirSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { friends, painting } from "../../../cloak/friends50.mjs";
import { lab, pigments, score } from "../../../src/core.ts";
import { previewEngine } from "../../../mixing/profile.mjs";

const protocol = JSON.parse(read(new URL("protocol.json", import.meta.url)));
const deck = JSON.parse(read(protocol.deck));
const ids = (xs) => xs.map((x) => x.id).sort();
assert.deepEqual(
  ids(deck.filter((a) => a.status === "备选").map((a) => a.card)),
  protocol.reserve.slice().sort(),
);
const distance = (x, y) =>
  Math.hypot(...lab(x).map((v, i) => v - lab(y)[i])) * 100;
const { mix } = await previewEngine();
const before = [],
  after = [],
  shortcuts = [];
enumerate(6, (s) => shortcuts.push(mix(s)));
const reserve = process.argv.includes("--reserve"),
  pack = reserve || process.argv.includes("--pack");
const prefix = reserve ? "reserve/" : "";
const zip = pack
  ? unzipSync(read("web/screening/mama50/mama50-studio.zip"), {
      filter: (f) => f.name.startsWith("reserve/") === reserve,
    })
  : {};
const palette = pack
  ? JSON.parse(Buffer.from(zip[prefix + "palette.json"]))
  : [];
const batch = reserve
  ? deck.filter((q) => q.status === "备选").map((q) => q.card)
  : friends;
const studio = (
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents:
        'export {phoneProof} from "./studio/screening/colour.ts"; export {checkWebPick} from "./studio/screening/web.ts"',
    },
    bundle: true,
    format: "iife",
    globalName: "studio",
    write: false,
  })
).outputFiles[0].text;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage({ offline: true });
  await installOrderReader(page);
  await page.addScriptTag({ content: studio });
  for (const art of batch) {
    const original = deck.find((x) => x.card.id === art.id),
      target = art.parts[0].color;
    const jpeg = (
      reserve
        ? Buffer.from(zip["reserve/images/" + art.id + ".jpg"])
        : painting(art.id + ".jpg")
    ).toString("base64");
    const q = palette.find((p) => p.artworkId === art.id);
    if (pack) assert(q && q.color === target, art.id);
    const png = q
      ? Buffer.from(zip[prefix + q.frame.file]).toString("base64")
      : null;
    const { colors, estimate, pick, display } = await page.evaluate(
      async ([art, jpeg, sizes, card, p, png]) => {
        const load = async (mime, data) => {
          const img = new Image();
          img.src = "data:image/" + mime + ";base64," + data;
          await img.decode();
          return img;
        };
        const img = await load("jpeg", jpeg),
          part = art.parts[0];
        const colors = window.readOrder(art, img, sizes);
        const canvas = document.createElement("canvas");
        function pixels(w, h, picture, x = 0, y = 0) {
          canvas.width = w;
          canvas.height = h;
          const c = canvas.getContext("2d", { willReadFrequently: true });
          c.drawImage(picture, x, y);
          const data = c.getImageData(0, 0, w, h);
          canvas.width = 0;
          return data;
        }
        const read = studio.phoneProof(
          pixels(img.width, img.height, img),
          art.focus,
          part.r,
          img,
        );
        const estimate = read(part.x, part.y, part.color);
        if (!p) return { colors, estimate };
        const [x, y, w, h] = p.frame.focus;
        const clean = await load("png", png);
        if (clean.width !== w || clean.height !== h)
          throw Error("底图范围不符");
        const source = pixels(card.w, card.h, clean, x, y);
        const map = (n, scale) => Math.floor((n + 0.5) * scale);
        const position = (x, y) => [
          map(x, img.width / card.w),
          map(y, img.height / card.h),
        ];
        const sample = (x, y, target) => read(...position(x, y), target);
        const region = { ...p.garment, index: 0 };
        const pick = studio.checkWebPick(
          source,
          { ...p, garment: region },
          { people: [], regions: [region] },
          region,
          sample,
        );
        const [u, v] = position(...pick.sample);
        const display = window.readOrder(
          { ...art, parts: [{ ...part, x: u, y: v, color: pick.color }] },
          img,
          sizes,
        );
        return { colors, estimate, pick, display };
      },
      [art, jpeg, protocol.screens, original.card, q, png],
    );
    const recipe = original.recipe.map((x) => pigments.indexOf(x));
    const reading = (target, drawn) => ({
      near: distance(target, drawn.local),
      screens: drawn.rings.map((x) => distance(target, x)),
    });
    const old = reading(target, colors);
    before.push({
      id: art.id,
      target,
      recipeScore: score(target, mix(recipe)),
      ...old,
    });
    const match = (measured, actual) => {
      for (const [i, v] of [actual.near, ...actual.screens].entries()) {
        const delta = [measured.near, ...measured.screens][i];
        assert(
          Math.abs(delta - v) < 0.3 && delta < 3 === v < 3,
          art.id + " 显示偏差 " + delta + " / " + v,
        );
      }
    };
    match(estimate, old);
    if (!pick) continue;
    assert.deepEqual(pick.frame.focus, q.frame.focus);
    assert.deepEqual(
      pick.frame.localSample.map((n, i) => n + pick.frame.focus[i]),
      pick.sample,
    );
    assert.equal(pick.frame.prompt, q.frame.prompt);
    assert.equal(pick.garment.owner, q.garment.owner);
    assert.equal(pick.garment.label, q.garment.label);
    assert.equal(pick.web.engine, "0.2");
    const state = pick.web.status;
    if (state === "blocked") {
      assert(reserve && !pick.passed, art.id + " 题目未通过");
      after.push({ id: art.id, state, reason: pick.web.reason });
      continue;
    }
    const now = reading(pick.color, display);
    match(pick.web.reading, now);
    const flagged = (a) => Math.max(a.near, ...a.screens) >= protocol.reviewAt;
    if (state === "moved") {
      assert(flagged(old) && !flagged(now), art.id);
      assert(distance(pick.color, target) <= protocol.maxShift);
      assert.deepEqual(pick.web.previous.sample, q.sample);
    } else {
      assert.deepEqual(pick.sample, q.sample);
      assert.equal(pick.color, target);
      assert.equal(state, flagged(old) ? "review" : "stable");
    }
    const steps = pick.recipe.map((x) => pigments.indexOf(x));
    assert(!shortcuts.some((col) => score(pick.color, col) >= 99));
    assert(steps.length >= 7 && steps.length <= 20 && pick.score >= 99);
    assert.equal(mix(steps), pick.mixed);
    assert.equal(score(pick.color, pick.mixed), pick.score);
    after.push({
      id: art.id,
      title: art.title,
      part: art.parts[0].name,
      state,
      target: pick.color,
      sample: pick.sample,
      origin: q.sample,
      steps: steps.length,
      score: pick.score,
      ...now,
    });
  }
} finally {
  await browser.close();
}
const drift = (x) => x >= protocol.reviewAt;
mkdirSync("web/screening/colour", { recursive: true });
if (pack) {
  const group = reserve ? "reserve" : "after";
  writeFileSync(
    "web/screening/colour/" + group + ".json",
    JSON.stringify(after, null, 2),
  );
  console.log(
    group,
    after.length,
    after
      .filter((a) => a.state !== "stable")
      .map((a) => a.id + " " + a.state + " " + a.target),
  );
}
if (reserve) {
  assert.deepEqual(ids(after), protocol.reserve.slice().sort());
  assert(after.every((row) => row.state === "stable" || row.state === "moved"));
} else {
  assert.equal(before.length, 50);
  for (const [key, test] of [
    ["neighbourhood", (a) => drift(a.near)],
    ["allScreens", (a) => a.screens.every(drift)],
    ["someScreens", (a) => a.screens.some(drift) && !a.screens.every(drift)],
    ["oldRecipeBelow99", (a) => a.recipeScore < 99],
  ])
    assert.deepEqual(
      ids(before.filter(test)),
      protocol[key].slice().sort(),
      key,
    );
  writeFileSync(
    "web/screening/colour/before.json",
    JSON.stringify(before, null, 2),
  );
  console.log(
    "原题 50 × 4，需复核",
    ids(before.filter((a) => drift(a.near) || a.screens.some(drift))).join(
      "、",
    ),
    "旧配方低于 99% 的有",
    before.filter((a) => a.recipeScore < 99).length,
    "道",
  );
  if (pack) {
    assert.equal(after.length, 50);
    assert(after.filter((a) => a.state === "moved").length >= 3);
    for (const id of protocol.protect)
      assert.equal(after.find((a) => a.id === id).state, "stable");
  }
}
