// Exhaustive, order-free search for the one-dose game. Never use historical
// compressed gesture counts to decide whether a recipe is reachable today.
import assert from "node:assert/strict";
import {
  colorHint,
  eligible,
  lab,
  score,
  scoreDistance,
  strokeWindow,
  pigments,
} from "../src/core.ts";
import { wardrobe } from "../src/mama.ts";
import { trialDeck } from "../src/strokeDeck.ts";
import { friends } from "../cloak/friends50.mjs";
import { season } from "../cloak/season.mjs";
import { lesson } from "../src/guide.ts";
import { median } from "./paths.mjs";

export const decks = {
  original: wardrobe,
  retarget: trialDeck(),
  wechat: season,
  friends,
};
export const teaching = [0, 0, 6, 6, 6, 6, 0, 0, 0, 0, 0, 0, 0];

// The visitor borrows the array. Copy it only when saving a witness.
export function enumerate(limit, visit) {
  const steps = [];
  let count = 0;
  function walk(start, left, inks) {
    if (!left) {
      count++;
      visit(steps, inks);
      return;
    }
    for (let i = start; i < pigments.length; i++) {
      const same = steps.at(-1) === i;
      steps.push(i);
      walk(i, left - 1, same ? inks : inks + 1);
      steps.pop();
    }
  }
  for (let n = 1; n <= limit; n++) walk(0, n, 0);
  return count;
}

function targets() {
  const unique = new Map();
  for (const set of Object.values(decks))
    for (const {
      parts: [{ color }],
    } of set) {
      if (!unique.has(color))
        unique.set(color, {
          color,
          point: lab(color),
          min95: Infinity,
          simple95: false,
          solution: null,
          minInks: Infinity,
          early: 0,
          near: 0,
          one: 0,
          stuck: 0,
          dark: 0,
          whiteWorse: 0,
        });
    }
  for (const card of friends) unique.get(card.parts[0].color).friends = true;
  return unique;
}

function closeCall(t, mix, steps, value, hex) {
  t.near++;
  let best = 0;
  for (let i = 0; i < pigments.length; i++) {
    const next = score(t.color, mix([...steps, i]));
    best = Math.max(best, next);
    if (i === 6 && colorHint(t.color, hex) === "偏暗") {
      t.dark++;
      if (next < value) t.whiteWorse++;
    }
  }
  if (eligible(best)) t.one++;
  if (best <= value) t.stuck++;
}

export function summarize(cards) {
  const solved = cards.filter((t) => t.solution);
  const sum = (k) => cards.reduce((a, t) => a + t[k], 0);
  const strokes = solved.map((t) => t.solution.steps.length);
  const medianOfAll = (xs) =>
    xs.length === cards.length && xs.every(Number.isFinite) ? median(xs) : null;
  return {
    cards: cards.length,
    simple95: cards.filter((t) => t.simple95).length,
    median95: medianOfAll(cards.map((t) => t.min95)),
    median99: medianOfAll(strokes),
    inksAtShortest: medianOfAll(solved.map((t) => t.solution.inks)),
    fewestInks: medianOfAll(cards.map((t) => t.minInks)),
    early: cards.filter((t) => eligible(t.early)).length,
    missing: cards.length - solved.length,
    shortest: Math.min(...strokes),
    longest: Math.max(...strokes),
    near: sum("near"),
    one: sum("one"),
    stuck: sum("stuck"),
    dark: sum("dark"),
    whiteWorse: sum("whiteWorse"),
  };
}

export function auditDecks(mix) {
  const byColor = targets(),
    all = [...byColor.values()];
  const combinations = enumerate(strokeWindow.max, (steps, inks) => {
    const n = steps.length,
      hex = mix(steps);
    const [l, a, b] = lab(hex);
    for (const t of all) {
      const dl = l - t.point[0],
        da = a - t.point[1],
        db = b - t.point[2];
      // The score rounds to tenths. Beyond 0.03 even 95% is unreachable.
      if (n >= strokeWindow.min && dl * dl + da * da + db * db > 0.03 ** 2)
        continue;
      const value =
        hex === t.color ? 100 : scoreDistance(Math.hypot(dl, da, db));
      if (n < strokeWindow.min) t.early = Math.max(t.early, value);
      if (value < 95) continue;
      t.min95 = Math.min(t.min95, n);
      if (n <= 10 && inks <= 3) t.simple95 = true;
      if (eligible(value)) {
        t.minInks = Math.min(t.minInks, inks);
        const s = t.solution;
        if (
          !s ||
          (n === s.steps.length &&
            (inks < s.inks || (inks === s.inks && value > s.score)))
        )
          t.solution = { steps: steps.slice(), inks, score: value, hex };
      } else if (t.friends && n >= 7 && n <= 17 && value >= 98)
        closeCall(t, mix, steps, value, hex);
    }
  });
  assert.equal(combinations, 3108104);
  const summary = {},
    witnesses = {};
  for (const [name, deck] of Object.entries(decks)) {
    const cases = deck.map((c) => byColor.get(c.parts[0].color));
    summary[name] = summarize(cases);
    if (name !== "friends")
      for (const k of ["near", "one", "stuck", "dark", "whiteWorse"])
        delete summary[name][k];
    witnesses[name] = deck.map(({ id }, i) => {
      const { color, min95, early, solution, minInks } = cases[i];
      if (solution)
        assert.equal(score(color, mix(solution.steps)), solution.score);
      return { id, color, min95, early, solution, minInks };
    });
  }
  const teachColor = mix(teaching);
  const tutorial = {
    color: teachColor,
    score: score(lesson.parts[0].color, teachColor),
  };
  return { combinations, summary, tutorial, witnesses };
}
