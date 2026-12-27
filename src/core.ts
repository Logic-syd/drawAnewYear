import { themes } from "./themes.ts";
import { gallery, type Artwork } from "./gallery.ts";
import spectral from "spectral.js";
export const pigments = [
  "朱砂",
  "藤黄",
  "石绿",
  "石青",
  "胭脂",
  "赭石",
  "蛤粉",
  "墨",
];
export const colors = [
  "#C42718",
  "#F5BC32",
  "#318874",
  "#0055C9",
  "#A63260",
  "#AA6035",
  "#FFFAF0",
  "#180F11",
];
const paints = colors.map((c) => new spectral.Color(c));
const capacity = 30;
export const strokeWindow = { min: 7, max: 20, longTravel: 300 } as const;
function tally(drops: number[]) {
  const counts = colors.map(() => 0);
  for (const i of drops) counts[i]++;
  return counts;
}
export function mix(drops: number[]) {
  return blend(tally(drops));
}
function blend(counts: number[]) {
  if (!counts.some(Boolean)) return null;
  return spectral
    .mix(
      ...counts.flatMap((n, i) =>
        n ? [[paints[i], n] as [spectral.Color, number]] : [],
      ),
    )
    .toString();
}
export function lab(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const distance = (a: number[], b: number[]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const scoreDistance = (d: number) =>
  Math.min(99.9, Math.max(0, Math.round((100 - 180 * d) * 10) / 10));
export const score = (a: string, b: string) =>
  a === b ? 100 : scoreDistance(distance(lab(a), lab(b)));
export const mean = (scores: number[]) =>
  Math.min(
    scores.every((s) => s === 100) ? 100 : 99.9,
    Math.round(
      scores.reduce((a, b) => a + Math.round(b * 10), 0) / scores.length,
    ) / 10,
  );

function shuffle<T>(arr: T[]) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
type RoundItem = Artwork & {
  separateFrom?: string[];
  measuredOpening?: boolean;
};

// Shuffle the available items. Among possible orders prefer one that
// separates similar dyes. Near the end that may no longer be possible.
function deal(
  pending: RoundItem[],
  previous: RoundItem | undefined,
  avoid: string[],
) {
  if (pending.length < 2) return pending;
  function similar(a: RoundItem, b: RoundItem) {
    return a.separateFrom?.includes(b.id) || b.separateFrom?.includes(a.id);
  }
  // Pick the opener independently so that a difficult-to-place color
  // doesn't get extra chances at the front when the tail is reshuffled.
  const draws = shuffle(pending);
  const candidates = draws.filter((a) => !avoid.includes(a.id));
  const first =
    candidates.find((a) => !previous || !similar(previous, a)) ??
    candidates[0] ??
    draws.find((a) => a.id !== avoid[0])!;
  const rest = draws.filter((a) => a !== first);
  let best: RoundItem[] = [],
    fewest = Infinity;
  for (let attempt = 0; attempt < 128; attempt++) {
    const order = [first, ...shuffle(rest)];
    let hits = 0;
    for (let i = 1; i < order.length; i++) {
      if (similar(order[i - 1], order[i])) hits++;
    }
    if (!hits || rest.length === 1) return order;
    if (hits < fewest) {
      best = order;
      fewest = hits;
    }
  }
  return best;
}
export type Store = { read: () => string; write: (data: string) => void };
export type Recipe = {
  id: string;
  part: number;
  counts: number[];
  color: string;
  rating: number;
};
export const eligible = (rating: number) => rating >= 99;
export function feedback(rating: number, target: string, color: string) {
  if (rating === 100) return "分毫不差！你与古人心有灵犀。";
  if (eligible(rating)) return "妙哉！这一抹中国色，与你重逢了。";
  if (rating >= 98) return "只差毫厘，就能把这抹颜色带回家了！";
  const lead =
    rating >= 90
      ? "神韵已现，颜色还"
      : rating >= 80
        ? "已有几分古韵，颜色还"
        : "这一笔有些";
  return lead + colorHint(target, color) + "。";
}
export function colorHint(target: string, color: string): string {
  const ref = lab(target);
  const [l, a, b] = lab(color).map((v, i) => v - ref[i]);
  const axis = Math.max(Math.abs(l), Math.abs(a), Math.abs(b));
  return axis === Math.abs(l)
    ? l > 0
      ? "偏亮"
      : "偏暗"
    : axis === Math.abs(a)
      ? a > 0
        ? "偏红"
        : "偏绿"
      : b > 0
        ? "偏黄"
        : "偏蓝";
}
function restore(
  works: Artwork[],
  r: Recipe & { drops?: number[] },
  collectible = true,
): Recipe | undefined {
  const part = works.find((a) => a.id === r?.id)?.parts[r?.part];
  if (!part) return;
  let counts = r.counts;
  if (
    !counts &&
    Array.isArray(r.drops) &&
    r.drops.every((i) => Number.isInteger(i) && i >= 0 && i < colors.length)
  )
    counts = tally(r.drops);
  if (
    !Array.isArray(counts) ||
    counts.length !== colors.length ||
    !counts.every(
      (n) => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER,
    ) ||
    !counts.some(Boolean)
  )
    return;
  if (
    blend(counts) === r.color &&
    score(part.color, r.color) === r.rating &&
    (!collectible || eligible(r.rating))
  )
    return { id: r.id, part: r.part, color: r.color, rating: r.rating, counts };
}
export class Game {
  store?: Store;
  private positions = themes.map(() => -1);
  theme = -1;
  startTheme(index: number, advance = false) {
    const group = themes[index];
    if (this.inRound || !group || (index === this.theme && !advance)) return;
    this.theme = index;
    const pos = (this.positions[index] =
      (this.positions[index] + 1) % group.tasks.length);
    const [id, part] = group.tasks[pos];
    this.art = this.works.find((a) => a.id === id)!;
    this.current = part;
    this.last[id] = part;
    this.retry();
    this.persist();
  }
  private remaining: string[] = [];
  private last: Record<string, number> = {};
  readonly works: Artwork[];
  readonly inRound: boolean;
  art: RoundItem;
  best: Record<string, Recipe> = {};
  finished = false;
  get index() {
    return this.works.indexOf(this.art);
  }
  get complete() {
    return this.inRound && this.works.every((a) => this.best[a.id]);
  }
  private upcoming: Artwork[] = [];
  practicing = false;
  get lastQuestion() {
    return this.upcoming.length === 0;
  }
  hasSaved(id: string) {
    return this.saved.some((entry) => entry.id === id);
  }
  get savedCount() {
    return new Set(this.saved.map((entry) => entry.id)).size;
  }
  get allSaved() {
    return this.inRound && this.savedCount === this.works.length;
  }

  current = 0;
  result?: Recipe;
  counts = tally([]);
  // One mark per contact, independent of stroke length and pigment dilution.
  readonly strokesByPigment = tally([]);
  private get strokes() {
    return this.strokesByPigment.reduce((sum, n) => sum + n, 0);
  }
  get overflow() {
    return this.strokes >= 100;
  }
  private before?: { pigment: number; counts: number[] };
  private tint?: string | null;
  saved: Recipe[] = [];
  local = true;
  constructor(store?: Store, series?: Artwork[]) {
    // Each player owns the order. The shared catalogue stays unchanged.
    this.works = series?.slice() ?? gallery;
    this.art = this.works[0];
    this.inRound = !!series;
    this.store = store;
    try {
      const h = JSON.parse(store?.read() || "{}");
      if (Array.isArray(h?.saved))
        for (const item of h.saved) {
          const entry = restore(this.works, item);
          if (entry) this.saved.push(entry);
        }
      if (this.inRound) {
        // Older saves also keyed their best scores by first submission.
        for (const [id, raw] of Object.entries(h?.best ?? {})) {
          const entry = restore(this.works, raw as Recipe, false);
          if (entry?.id === id) this.best[id] = entry;
        }
        // Older versions could clear scores while keeping valid collections.
        // A saved recipe also proves that the item was submitted.
        for (const entry of this.saved) this.recordBest(entry);
        this.dealRound(h?.id, h?.opening);
        return;
      }
      themes.forEach((t, i) => {
        const pos = h.positions?.[i];
        if (Number.isInteger(pos) && t.tasks[pos]) this.positions[i] = pos;
      });
      if (Array.isArray(h.remaining))
        this.remaining = this.works
          .map((a) => a.id)
          .filter((k) => h.remaining.includes(k));
      for (const a of this.works)
        if (Number.isInteger(h.last?.[a.id]) && a.parts[h.last[a.id]])
          this.last[a.id] = h.last[a.id];
      if (h.id && this.works.some((a) => a.id === h.id)) {
        this.art = this.works.find((a) => a.id === h.id)!;
        this.current = this.last[h.id] ?? 0;
        return;
      }
    } catch {}
    if (this.inRound) {
      this.dealRound();
      return;
    }
    this.remaining = this.works.slice(1).map((a) => a.id);
    this.last[this.art.id] = 0;
    this.persist();
  }
  private opening?: string;
  private dealRound(previousId?: string, previousOpening?: string) {
    const played = Object.keys(this.best).map((id) =>
      this.works.find((a) => a.id === id)!,
    );
    const avoid = [previousId, previousOpening].filter(
      (s): s is string => typeof s === "string",
    );
    // Show new questions first. Later passes revisit every uncollected
    // question once, without changing the order of the scorecard.
    const newItems = this.works.filter((a) => !this.best[a.id]);
    this.practicing = newItems.length === 0;
    this.upcoming = deal(
      this.practicing ? played.filter((a) => !this.hasSaved(a.id)) : newItems,
      this.practicing
        ? played.find((a) => a.id === previousId)
        : played[played.length - 1],
      avoid,
    );
    this.works.splice(
      0,
      this.works.length,
      ...played,
      ...(this.practicing ? [] : this.upcoming),
    );
    const first = this.upcoming.shift();
    this.finished = !first;
    this.art =
      first ??
      played.find((a) => a.id === previousId) ??
      played[played.length - 1];
    this.opening = this.art.id;
    this.current = 0;
    this.result = undefined;
    this.empty();
    this.persist();
  }
  private persist() {
    try {
      this.store?.write(
        JSON.stringify({
          id: this.art.id,
          saved: this.saved,
          ...(this.inRound
            ? { best: this.best, opening: this.opening }
            : {
                last: this.last,
                positions: this.positions,
                remaining: this.remaining,
              }),
        }),
      );
      this.local = !!this.store;
    } catch {
      this.local = false;
    }
  }
  get canSubmit() {
    return this.strokes > 0 && !this.overflow && !this.done && !this.finished;
  }
  get canAdvance() {
    // Only an explicit submission for this item unlocks the next one.
    // Resetting or retrying never erases a submitted score.
    return (
      this.inRound &&
      !this.finished &&
      !this.overflow &&
      !!this.best[this.art.id]
    );
  }
  advance() {
    if (!this.canAdvance) return;
    const next = this.upcoming.shift();
    if (!next) {
      this.finished = true;
      this.persist();
      return;
    }
    this.art = next;
    this.current = 0;
    this.retry();
  }
  revisit(index: number) {
    const art = this.works[index];
    if (!this.finished || !art || !this.best[art.id]) return;
    this.finished = false;
    this.art = art;
    this.current = 0;
    this.empty();
    this.result = this.best[art.id];
    this.persist();
  }
  restart() {
    if (!this.finished || this.allSaved) return;
    this.dealRound(this.art.id, this.opening);
  }
  next() {
    if (this.inRound) return this.advance();
    if (!this.remaining.length) this.remaining = this.works.map((a) => a.id);
    const id = shuffle(this.remaining).find((k) => k !== this.art.id)!;
    this.choose(id);
  }
  choose(id: string) {
    if (this.inRound) return;
    const art = this.works.find((a) => a.id === id);
    if (!art || art === this.art) return;
    this.remaining = this.remaining.filter((k) => k !== id);
    this.art = art;
    this.nextPart();
  }
  nextPart() {
    if (this.inRound) return;
    const { id, parts } = this.art;
    this.current =
      this.last[id] === undefined
        ? Math.floor(Math.random() * parts.length)
        : (this.last[id] + 1) % parts.length;
    this.last[id] = this.current;
    this.retry();
    this.persist();
  }
  retry() {
    this.result = undefined;
    this.empty();
    if (this.inRound) this.persist();
  }
  get part() {
    return this.art.parts[this.current];
  }
  get done() {
    return !!this.result;
  }
  get mixed() {
    if (this.tint === undefined) this.tint = blend(this.counts);
    return this.tint;
  }
  empty() {
    this.strokesByPigment.fill(0);
    this.before = undefined;
    this.counts.fill(0);
    this.tint = null;
  }
  cancelStroke() {
    if (!this.before) return;
    this.strokesByPigment[this.before.pigment]--;
    this.counts = this.before.counts;
    this.before = undefined;
    this.tint = undefined;
  }
  get fills() {
    return this.art.parts.map((_, j) =>
      j === this.current ? (this.result?.color ?? this.mixed) : undefined,
    );
  }
  add(i: number) {
    if (this.done || this.overflow) return;
    this.strokesByPigment[i]++;
    this.before = { pigment: i, counts: this.counts };
    this.extendStroke(i, 0);
  }
  // Recompute from the touch-down snapshot so event frequency cannot affect the mix.
  extendStroke(i: number, distance: number) {
    if (!this.before || this.before.pigment !== i) return;
    const before = this.before.counts;
    // A long pass adds one extra dose during the first six contacts.
    // Always use the snapshot: moving back and forth cannot stack this bonus.
    // The target selector excludes every reachable color in this phase.
    if (this.art.measuredOpening && this.strokes < strokeWindow.min) {
      this.counts = before.slice();
      this.counts[i] += distance >= strokeWindow.longTravel ? 2 : 1;
      this.tint = undefined;
      return;
    }
    const total = before.reduce((sum, n) => sum + n, 0);
    // Give the first few strokes room to make a mark without disturbing short recipes.
    const threshold = Math.max(30, 240 - 35 * Math.max(0, total - 6));
    const travel = Math.max(0, distance - threshold);
    // A long stroke runs out of fresh pigment. Even in a full dish it can
    // replace at most a sixth of the paint. Do not dilute a partly filled dish.
    const maxDose = Math.max(2, total / 6);
    const dose = 1 + (maxDose - 1) * (1 - Math.exp(-travel / 140));
    const keep = total + dose > capacity ? (capacity - dose) / total : 1;
    this.counts = before.map((n, j) => n * keep + (j === i ? dose : 0));
    this.tint = undefined;
  }
  private recordBest(entry: Recipe) {
    const best = this.best[entry.id];
    if (!best || entry.rating > best.rating) this.best[entry.id] = entry;
  }
  confirm() {
    if (!this.canSubmit) return;
    const color = this.mixed;
    if (!color) return;
    this.result = {
      color,
      id: this.art.id,
      part: this.current,
      counts: [...this.counts],
      rating: score(this.part.color, color),
    };
    this.empty();
    if (this.inRound) {
      this.recordBest(this.result);
      this.persist();
    }
  }
  get collected() {
    const r = this.result;
    return (
      !!r &&
      this.saved.some(
        (v) => v.id === r.id && v.part === r.part && v.color === r.color,
      )
    );
  }
  collect() {
    if (!this.result || !eligible(this.result.rating) || this.collected) return;
    this.saved.unshift(this.result);
    this.persist();
  }
}
