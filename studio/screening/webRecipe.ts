import {
  colors,
  eligible,
  lab,
  score,
  scoreDistance,
  strokeWindow,
} from "../../src/core.ts";
import curve from "../../src/paintCurve.ts";

type Recipe = { steps: number[]; color: string; score: number };
type Entry = { color: string; taps: string; l: number; a: number; b: number };

// Use the same curve as the 0.2 browser bundle. Do not switch the mixer
// globally: the legacy exports and WeChat still replay their own recipes.
const paints = colors.map((hex) => new curve.Color(hex));
function blend(counts: number[]) {
  return curve
    .mix(
      ...counts.flatMap((n, i) =>
        n ? [[paints[i], n] as [(typeof paints)[number], number]] : [],
      ),
    )
    .toString();
}

// A score rounding to 99% can be at most 1.05 / 180 away in OKLab.
// Check adjacent cells, including when the candidate falls on a boundary.
const cell = (x: number) => Math.floor(x / 0.006);
const key = (l: number, a: number, b: number) => (l * 256 + a) * 256 + b;
type Index = Map<number, Entry[]>;
const early: Index = new Map(),
  playable: Index = new Map();
let built = 0;
function extend(length: number, cells: Index) {
  const counts = colors.map(() => 0);
  const taps: number[] = [];
  function visit(start: number, inks: number) {
    if (taps.length === length) {
      const color = blend(counts);
      const [l, a, b] = lab(color);
      const id = key(cell(l), cell(a), cell(b));
      let bucket = cells.get(id);
      if (!bucket) cells.set(id, (bucket = []));
      // Lengths are indexed in order. A repeated RGB needs just one witness.
      if (!bucket.some((item) => item.color === color))
        bucket.push({ color, taps: taps.join(""), l, a, b });
      return;
    }
    for (let i = start; i < counts.length; i++) {
      const next = inks + Number(counts[i] === 0);
      // Enumerate all 3,002 shortcuts. Only the fallback search is
      // bounded to four pigments, regardless of the preferred recipe.
      if (length >= strokeWindow.min && next > 4) continue;
      counts[i]++;
      taps.push(i);
      visit(i, next);
      taps.pop();
      counts[i]--;
    }
  }
  visit(0, 0);
  built = length;
}

function find(target: string, [l, a, b]: number[], cells: Index) {
  let best: Recipe | undefined;
  for (let x = cell(l) - 1; x <= cell(l) + 1; x++)
    for (let y = cell(a) - 1; y <= cell(a) + 1; y++)
      for (let z = cell(b) - 1; z <= cell(b) + 1; z++) {
        const bucket = cells.get(key(x, y, z));
        if (!bucket) continue;
        for (const e of bucket) {
          if (best && e.taps.length > best.steps.length) break;
          const rating =
            e.color === target
              ? 100
              : scoreDistance(Math.hypot(l - e.l, a - e.a, b - e.b));
          if (
            eligible(rating) &&
            (!best || e.taps.length < best.steps.length || rating > best.score)
          )
            best = {
              steps: Array.from(e.taps, Number),
              color: e.color,
              score: rating,
            };
        }
      }
  return best;
}

// No result means "do not export": an early shortcut exists, or we
// couldn't prove playability. No target is altered to obtain a solution.
export function webRecipe(
  target: string,
  preferred?: number[],
): Recipe | undefined {
  if (!/^#[\da-f]{6}$/i.test(target)) return;
  target = target.toUpperCase();
  const point = lab(target);
  const { min, max } = strokeWindow;
  while (built + 1 < min) extend(built + 1, early);
  if (find(target, point, early)) return;
  if (preferred && preferred.length >= min && preferred.length <= max) {
    const counts = colors.map(() => 0);
    for (const i of preferred) {
      if (!Number.isInteger(i) || i < 0 || i >= counts.length) break;
      counts[i]++;
    }
    if (counts.reduce((sum, n) => sum + n, 0) === preferred.length) {
      const color = blend(counts),
        rating = score(target, color);
      if (eligible(rating))
        return { steps: preferred.slice(), color, score: rating };
    }
  }
  for (;;) {
    const solution = find(target, point, playable);
    if (solution || built === max) return solution;
    extend(built + 1, playable);
  }
}
