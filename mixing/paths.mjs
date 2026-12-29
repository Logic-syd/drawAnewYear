// Inputs are pigment indices, one per contact, always below the capacity limit.
// These are probes of the mixing curve, not observations of players.
import { lab, pigments } from "../src/core.ts";

const indices = pigments.map((_, i) => i);
const repeat = (i, n) => Array(n).fill(i);
export const median = (a) => {
  const values = a.slice().sort((x, y) => x - y);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
};
const rounded = (x) => Number(x.toFixed(6));
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function* probes(group) {
  // Always test both orders. Also test a larger range of starting quantities
  // and a third pigment on an already mixed base.
  if (group === "mixed") {
    for (const [a, b] of [
      [1, 1],
      [2, 1],
      [3, 2],
      [5, 3],
      [8, 4],
      [12, 6],
      [16, 8],
    ])
      for (const i of indices)
        for (const j of indices) {
          if (i === j || (a === b && i > j)) continue;
          for (const k of indices)
            if (i !== k && j !== k)
              yield { base: [...repeat(i, a), ...repeat(j, b)], add: k };
        }
    return;
  }
  if (group !== "four" && group !== "other") throw Error("Unknown probe");
  for (const n of group === "four" ? [4] : [1, 2, 3, 5, 6, 8, 12, 16, 24])
    for (const i of indices)
      for (const j of indices)
        if (i !== j) yield { base: repeat(i, n), add: j };
}

export function trace(mix, { base, add }) {
  const colors = Array.from({ length: 7 }, (_, j) =>
    mix([...base, ...repeat(add, j)]),
  );
  const points = colors.map(lab);
  const steps = points.slice(1).map((c, i) => distance(c, points[i]));
  return { colors, steps };
}

export function motion(mix, paths) {
  const first = [];
  let jumps = 0,
    later = 0,
    second = 0;
  let bends = 0;
  for (const path of paths) {
    const { steps } = trace(mix, path);
    first.push(steps[0]);
    for (let i = 1; i < steps.length; i++) {
      const d = steps[i],
        prev = steps[i - 1];
      if (d > 0 && d >= 1.5 * prev) {
        if (i === 1) jumps++;
        // Separate large changes from near-zero 8-bit channel rounding.
        if (d >= 0.01) {
          if (i === 1) second++;
          else later++;
        }
      }
      bends += Math.abs(d - prev);
    }
  }
  first.sort((a, b) => a - b);
  return {
    paths: first.length,
    jumps,
    second,
    later,
    meanStepChange: rounded(bends / (first.length * 5)),
    medianFirst: rounded(median(first)),
    p90First: rounded(first[Math.ceil(first.length * 0.9) - 1]),
    maxFirst: rounded(first.at(-1)),
  };
}

export const groups = ["four", "other", "mixed"];
export const measure = (mix) =>
  Object.fromEntries(
    groups.map((group) => [group, motion(mix, probes(group))]),
  );

// Extra stress cases, kept out of the frozen 0.1 sample. In particular,
// check for delayed jumps when adding a fourth pigment to three others.
function* layered(weights, selected = []) {
  const at = selected.length;
  for (const i of indices) {
    if (selected.includes(i)) continue;
    if (at === weights.length) {
      yield {
        base: selected.flatMap((id, k) => repeat(id, weights[k])),
        add: i,
      };
    } else {
      if (at && weights[at] === weights[at - 1] && i < selected.at(-1))
        continue;
      yield* layered(weights, [...selected, i]);
    }
  }
}

export function stress(mix) {
  const series = [
    [[7], [9], [10], [13], [14], [17], [18], [20], [22], [23]],
    [
      [4, 1],
      [7, 2],
      [9, 6],
      [10, 10],
      [14, 2],
    ],
    [
      [1, 1, 1],
      [3, 2, 1],
      [6, 3, 2],
      [5, 4, 3],
      [8, 5, 4],
      [12, 7, 5],
    ],
  ];
  return series.map((ratios) =>
    motion(
      mix,
      ratios.flatMap((weights) => [...layered(weights)]),
    ),
  );
}
