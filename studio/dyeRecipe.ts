import {
  eligible,
  lab,
  mix,
  pigments,
  scoreDistance,
  strokeWindow,
} from "../src/core.ts";

// Pigment indices are single digits. Retain one string per recipe rather
// than hundreds of thousands of long arrays throughout a batch.
type Entry = { color: string; l: number; a: number; b: number; taps: string };
type Recipe = { steps: number[]; color: string; score: number };

// 99% includes rounding and has a radius of 1.05 / 180 in OKLab.
// With 0.006 cells, only the cell and its immediate neighbors can qualify.
const cell = (x: number) => Math.floor(x / 0.006);
const key = (l: number, a: number, b: number) => (l * 256 + a) * 256 + b;

function buildIndex() {
  const cells = new Map<number, Entry[]>();
  const counts = pigments.map(() => 0);
  const taps: number[] = [];
  function visit(start: number, contacts: number, kinds: number) {
    const early = contacts < strokeWindow.min;
    // Enumerate every early shortcut, including those with five or six
    // pigments. Limit only the search for positive tap witnesses to keep
    // the one-time offline worker cost small.
    if (!early && (kinds > 4 || (kinds === 4 && taps.length > 18))) return;
    if (taps.length) {
      const color = mix(taps)!;
      const [l, a, b] = lab(color);
      const id = key(cell(l), cell(a), cell(b));
      let bucket = cells.get(id);
      if (!bucket) cells.set(id, (bucket = []));
      bucket.push({ color, l, a, b, taps: early ? "" : taps.join("") });
    }
    if (taps.length === strokeWindow.max) return;
    for (let i = start; i < counts.length; i++) {
      counts[i]++;
      taps.push(i);
      // The first six contacts can each deposit one or two units of a
      // single pigment. Minimum contacts = sum of ceil(count / 2).
      visit(i, contacts + (counts[i] % 2), kinds + Number(counts[i] === 1));
      taps.pop();
      counts[i]--;
    }
  }
  visit(0, 0, 0);
  return cells;
}

let index: ReturnType<typeof buildIndex> | undefined;

// A result proves the target is safe and solvable. An absent result is
// inconclusive: a different mix or a measured swipe might work.
export function dyeRecipe(target: string): Recipe | undefined {
  if (!/^#[\da-f]{6}$/i.test(target)) return;
  index ??= buildIndex();
  const [l, a, b] = lab(target);
  let best: Recipe | undefined;
  for (let x = cell(l) - 1; x <= cell(l) + 1; x++)
    for (let y = cell(a) - 1; y <= cell(a) + 1; y++)
      for (let z = cell(b) - 1; z <= cell(b) + 1; z++) {
        const bucket = index.get(key(x, y, z));
        if (!bucket) continue;
        for (const entry of bucket) {
          const { color, taps } = entry;
          const d = Math.hypot(l - entry.l, a - entry.a, b - entry.b);
          const score = color === target ? 100 : scoreDistance(d);
          if (!eligible(score)) continue;
          if (!taps) return;
          if (
            !best ||
            taps.length < best.steps.length ||
            (taps.length === best.steps.length && score > best.score)
          )
            best = { steps: Array.from(taps, Number), color, score };
        }
      }
  return best;
}
