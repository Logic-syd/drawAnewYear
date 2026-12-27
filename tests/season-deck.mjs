import { readFileSync as read } from "node:fs";
import { pigments } from "../src/core.ts";
import { season as legacy } from "../cloak/season.mjs";
export const fresh = process.argv.includes("--fifty");
const batch = fresh ? await import("../cloak/friends50.mjs") : null;
export const season = batch?.friends ?? legacy;
export const rootDir = batch ? "web/friends50" : "web/season";
const suffix = batch ? "." + batch.edition : "";
export const progressKey = "nian.cloak.studio.v1" + suffix,
  notesKey = "nian.cloak.playtest.1" + suffix,
  calendarKey = "nian.cloak.calendar.1" + suffix;
const json = (path) => JSON.parse(read(path, "utf8"));
const sums = batch ? json("cloak/friends50/images.json") : null;
export const cases = batch
  ? json("tests/screening/mama50/selection.json")
      .filter((a) => a.status === "主选")
      .map(({ card, recipe, score }) => ({
        id: card.id,
        title: card.title,
        color: card.parts[0].color,
        sample: card.parts[0].sample,
        focus: card.focus,
        taps: recipe.map((name) => pigments.indexOf(name)),
        score,
        jpg: sums[card.id],
      }))
  : json("tests/season-recipes.json");
