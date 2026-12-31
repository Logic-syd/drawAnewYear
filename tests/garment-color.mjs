// Run directly for the two standard builds, or pass --mixing after
// npm run mixing:verify to replay the 0.2 web recipes alongside WeChat.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { decks, teaching } from "../mixing/decks.mjs";
import { previewEngine } from "../mixing/profile.mjs";
import { colors, eligible, mix, pigments, score } from "../src/core.ts";
import { lesson } from "../src/guide.ts";

const json = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url)));
const preview = process.argv.includes("--mixing");
const web = preview
  ? json("../web/mixing/0.2.json").witnesses.friends.map((r) => [
      r.id,
      r.solution.steps,
    ])
  : json("./screening/mama50/selection.json")
      .filter((r) => r.status === "主选")
      .map((r) => [r.card.id, r.recipe.map((name) => pigments.indexOf(name))]);
const wx = json("./season-recipes.json").map((r) => [r.id, r.taps]);
const cards = [];
function add(platform, deck, recipes, formula) {
  const steps = new Map([...recipes, [lesson.id, teaching]]);
  for (const art of [lesson, ...deck]) {
    const target = art.parts[0].color,
      recipe = formula(steps.get(art.id));
    assert(
      eligible(score(target, recipe)),
      platform + " " + art.id + " 参考配方未达标",
    );
    // A red or blue far from the target catches substituting the answer
    // for the player's actual dye.
    const [red, , , blue] = colors;
    const wrong = score(target, red) < score(target, blue) ? red : blue;
    cards.push({ platform, art, dyes: { target, recipe, wrong } });
  }
}
add(
  preview ? "web-0.2" : "web",
  decks.friends,
  web,
  preview ? (await previewEngine()).mix : mix,
);
add("wx", decks.wechat, wx, mix);

// Check each style once at the palette limits as well. Near-white dyes clip
// the highlights, so an otherwise balanced sheen can still darken the cloth.
const styles = new Map(cards.map(({ art }) => [art.piece ?? art.id, art]));
for (const art of styles.values()) {
  const dyes = Object.fromEntries(colors.map((hex, i) => [pigments[i], hex]));
  cards.push({
    platform: "palette",
    art,
    dyes: { ...dyes, undyed: "#fffdfa" },
  });
}

const bundle = await build({
  stdin: {
    resolveDir: import.meta.dirname,
    contents:
      'export {displayOrder} from "../src/cloak.ts"; export {lab} from "../src/core.ts";',
  },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "game",
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const results = await page.evaluate((cards) => {
    // Match the phone panel at 392 × 674 and 2 device pixels per CSS pixel.
    const k = (674 - 12) / 790,
      h = 674 - 519 * k;
    const c = document
      .createElement("canvas")
      .getContext("2d", { willReadFrequently: true });
    c.canvas.width = 392 * 2;
    c.canvas.height = 674 * 2;
    c.scale(2, 2);
    c.lineJoin = c.lineCap = "round";
    const blank = document.createElement("canvas");
    const x = 196 - 175 * k,
      y = 64 * k,
      width = 350 * k;
    function render(art, dye) {
      c.clearRect(0, 0, 392, 674);
      game.displayOrder(c, blank, art, x, y, width, h, dye, "");
      // Only the right panel, in device pixels. Keep the original origin
      // because moving the gradient also moves browser dithering.
      return c.getImageData(337, 156, 350, 412).data;
    }
    const masks = new Map(),
      labs = new Map();
    const sum = (p, i) => p[i] + p[i + 1] + p[i + 2];
    function fabric(art) {
      const key = art.piece ?? art.id;
      if (!masks.has(key)) {
        // At least 50% response to the dye over the three channels.
        // Fixed trim and gold thread should not count as discoloured cloth.
        const white = render(art, "#FFFFFF"),
          black = render(art, "#000000"),
          indices = [];
        for (let i = 0; i < white.length; i += 4) {
          if (sum(white, i) - sum(black, i) >= (3 * 255) / 2) indices.push(i);
        }
        if (!indices.length) throw Error("无可染区域 " + key);
        masks.set(key, indices);
      }
      return masks.get(key);
    }
    function measure(art, dye) {
      const mask = fabric(art),
        pixels = render(art, dye),
        ref = game.lab(dye);
      let L = 0,
        A = 0,
        B = 0,
        close = 0;
      for (const i of mask) {
        const rgb = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
        if (!labs.has(rgb))
          labs.set(rgb, game.lab("#" + rgb.toString(16).padStart(6, "0")));
        const [l, a, b] = labs.get(rgb);
        const dl = l - ref[0],
          da = a - ref[1],
          db = b - ref[2];
        L += dl;
        A += da;
        B += db;
        if (100 * Math.hypot(dl, da, db) <= 3) close++;
      }
      return {
        delta: (100 * Math.hypot(L, A, B)) / mask.length,
        coverage: close / mask.length,
      };
    }
    return cards.flatMap(({ platform, art, dyes }) =>
      Object.entries(dyes).map(([test, dye]) => ({
        platform,
        id: art.id,
        piece: art.piece,
        test,
        dye,
        ...measure(art, dye),
      })),
    );
  }, cards);
  const failures = results.filter((r) => !(r.delta <= 2 && r.coverage >= 0.7));
  const worst = Math.max(...results.map((r) => r.delta)),
    least = Math.min(...results.map((r) => r.coverage));
  console.log(
    `成衣显色 ${results.length - failures.length}/${results.length}，最大整体色差 ${worst.toFixed(3)}，最低接近底色占比 ${(100 * least).toFixed(2)}%`,
  );
  if (failures.length) console.table(failures);
  assert.equal(failures.length, 0);
} finally {
  await browser.close();
}
