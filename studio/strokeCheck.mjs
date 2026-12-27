import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  Game,
  eligible,
  lab,
  mix,
  pigments,
  score,
  strokeWindow,
} from "../src/core.ts";
import { Mixing } from "../src/mixing.ts";

// During the opening, a contact can deposit one or two units of just one pigment.
// For c units of a given pigment, the minimum contact count is ceil(c/2).
// The original continuous rule takes over on contact seven.
export function* mixtures(limit) {
  const steps = [],
    counts = pigments.map(() => 0);
  function* visit(start, left, contacts) {
    if (!left) {
      yield { steps: steps.slice(), contacts, hex: mix(steps) };
      return;
    }
    for (let i = start; i < counts.length; i++) {
      counts[i]++;
      steps.push(i);
      yield* visit(i, left - 1, contacts + (counts[i] % 2));
      steps.pop();
      counts[i]--;
    }
  }
  for (let n = 1; n <= limit; n++) yield* visit(0, n, 0);
}

// Exact pass/fail for opening shortcuts, conservative admission by tap witness.
// A point lacking a tap witness might still work with a carefully measured swipe.
export function analyzeBatch(data) {
  if (!Array.isArray(data) || !data.length)
    throw Error("Provide at least one target");
  const cells = new Map(),
    res = data.map(({ id, name, color }) => {
      if (!/^#[\da-f]{6}$/i.test(color)) throw Error("Expected #RRGGBB");
      return {
        id,
        name,
        color: color.toUpperCase(),
        earlyBest: 0,
        earlyExample: null,
        tapCount: null,
        steps: null,
        tapScore: null,
        passed: false,
      };
    });
  // Include target in nearby cells. The 99% radius is ~.00584, smaller than 1/100.
  function key(x, y, z) {
    return (x * 256 + y) * 256 + z;
  }
  function cell(c) {
    return lab(c).map((n) => Math.floor(100 * n));
  }
  for (const t of res) {
    const [x, y, z] = cell(t.color);
    for (let p = x - 1; p <= x + 1; p++)
      for (let q = y - 1; q <= y + 1; q++)
        for (let r = z - 1; r <= z + 1; r++) {
          const k = key(p, q, r);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(t);
        }
  }
  let total = 0,
    early = 0;
  for (const { hex, steps, contacts } of mixtures(strokeWindow.max)) {
    total++;
    if (contacts < strokeWindow.min) {
      early++;
      for (const t of res) {
        const value = score(t.color, hex);
        if (value > t.earlyBest) {
          t.earlyBest = value;
          t.earlyExample = compress(steps);
        }
      }
    }
    const bucket = cells.get(key(...cell(hex)));
    if (!bucket) continue;
    for (const t of bucket) {
      if (t.tapCount !== null && t.tapCount < steps.length) continue;
      const value = score(t.color, hex);
      if (!eligible(value) || (t.tapScore !== null && value <= t.tapScore))
        continue;
      t.steps = steps.slice();
      t.tapCount = steps.length;
      t.tapScore = value;
    }
  }
  for (const t of res) {
    t.passed =
      !eligible(t.earlyBest) &&
      t.tapCount !== null &&
      t.tapCount >= strokeWindow.min &&
      t.tapCount <= strokeWindow.max;
    if (t.passed) {
      const replayed = replay(
        t,
        t.steps.map((i) => [i, false]),
      );
      if (replayed.rating !== t.tapScore)
        throw Error("Tap replay differs from simulation for " + t.name);
      const actions = compress(t.steps);
      const result = replay(t, actions);
      if (result.rating !== t.tapScore)
        throw Error("Gesture replay differs from simulation for " + t.name);
      t.gestures = actions;
      t.gestureCount = actions.length;
    }
  }
  return { total, early, results: res };
}

export function compress(steps) {
  const counts = pigments.map((_, i) => steps.filter((c) => c === i).length);
  const actions = [];
  // Group pairs only while the opening rule is active.
  for (let i = 0; i < counts.length; i++) {
    while (counts[i] >= 2 && actions.length < strokeWindow.min - 1) {
      actions.push([i, true]);
      counts[i] -= 2;
    }
  }
  for (let i = 0; i < counts.length; i++)
    for (let j = 0; j < counts[i]; j++) actions.push([i, false]);
  return actions;
}
export function replay(target, actions) {
  const g = new Game(undefined, [
    {
      id: target.id || "test",
      measuredOpening: true,
      parts: [{ color: target.color }],
    },
  ]);
  const m = new Mixing(g);
  for (const [pigment, long] of actions) {
    m.selected = pigment;
    m.begin({ x: 161, y: 101 });
    if (long) {
      m.move({ x: 321, y: 101 });
      m.move({ x: 161, y: 101 });
    }
    m.end();
  }
  g.confirm();
  return g.result;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const src = JSON.parse(
    readFileSync(process.argv[2] || "tests/stroke-candidates.json", "utf8"),
  );
  console.log(JSON.stringify(analyzeBatch(src), null, 2));
}
