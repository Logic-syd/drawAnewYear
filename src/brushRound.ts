import {
  Game,
  pigments,
  score,
  strokeWindow,
  type Recipe,
  type Store,
} from "./core.ts";
import type { Order } from "./mama.ts";

// A dose is not a finger contact. Store actual contact counts alongside a
// best result so a later visit to the scorecard can recover both precisely.
// Do not guess counts for old entries that have only pigment weights.
function validBrush(marks: unknown, r: Recipe): marks is number[] {
  if (
    !Array.isArray(marks) ||
    marks.length !== pigments.length ||
    !Array.isArray(r?.counts)
  )
    return false;
  if (
    !marks.every(
      (n, i) =>
        Number.isInteger(n) && n >= 0 && n < 100 && n > 0 === r.counts[i] > 0,
    )
  )
    return false;
  const strokes = marks.reduce((a, b) => a + b, 0);
  return strokes > 0 && strokes < 100;
}

type Marks = Record<string, number[]>;
function remember(store: Store, stamps: Marks): Store {
  return {
    read() {
      const raw = store.read();
      const saved = JSON.parse(raw || "{}");
      for (const id of Object.keys(saved?.best ?? {})) {
        const r = saved.best[id];
        if (validBrush(r?.contacts, r)) stamps[id] = r.contacts;
      }
      return raw;
    },
    write(raw) {
      const state = JSON.parse(raw);
      for (const id of Object.keys(state.best)) {
        const r = state.best[id];
        if (validBrush(stamps[id], r)) r.contacts = stamps[id];
      }
      store.write(JSON.stringify(state));
    },
  };
}

const ramp = (n: number) => Math.max(0, Math.min(n, 1));
const span = 96; // logical pixels, about half the width of the dish

// Keep the fixed reference engine and its six-stroke admission test intact.
// Only the 35-picture playtest adapts the brush to a returned dish.
export class BrushRound extends Game {
  private marks: Marks;
  private previous?: { pigment: number; counts: number[] };
  private recent?: { result: Recipe; contacts: number[] };
  private restored?: string;
  previousVerdict?: Recipe;
  constructor(store: Store, batch: Order[]) {
    const marks: Marks = Object.create(null);
    super(remember(store, marks), batch);
    this.marks = marks;
  }
  get fineBrush() {
    return (
      !!this.previousVerdict &&
      this.strokesByPigment.reduce((a, b) => a + b, 0) >= strokeWindow.min - 1
    );
  }
  override get mixed() {
    return this.restored ?? super.mixed;
  }
  override empty() {
    super.empty();
    this.previousVerdict = undefined;
    this.restored = undefined;
    this.previous = undefined;
    this.recent = undefined;
  }
  override add(i: number) {
    if (
      this.done ||
      this.finished ||
      this.overflow ||
      !Number.isInteger(i) ||
      i < 0 ||
      i >= pigments.length
    )
      return;
    this.previous = { pigment: i, counts: this.counts };
    this.restored = undefined;
    super.add(i);
  }
  override cancelStroke() {
    super.cancelStroke();
    this.previous = undefined;
  }
  override extendStroke(i: number, distance: number) {
    if (
      !this.previous ||
      this.previous.pigment !== i ||
      !Number.isFinite(distance)
    )
      return;
    const n = this.strokesByPigment.reduce((a, b) => a + b, 0);
    if (n < strokeWindow.min) {
      // An opening stroke still deposits exactly one or two units.
      super.extendStroke(i, distance >= span ? strokeWindow.longTravel : 0);
      return;
    }
    // Let Game invalidate its colour cache. Recompute from the original
    // touch-down (never the previous pointermove), including at capacity.
    super.extendStroke(i, 0);
    const fine = !!this.previousVerdict;
    if (!fine && distance <= 12) return;
    const base = this.previous.counts;
    const total = base.reduce((a, b) => a + b, 0);
    const light = fine ? 0.25 : 1;
    const strong = fine ? 1 : Math.max(2, total / 6);
    const amount =
      light + (strong - light) * ramp((distance - 12) / (span - 12));
    const keep = total + amount > 30 ? (30 - amount) / total : 1;
    this.counts = base.map((v, k) => v * keep + (k === i ? amount : 0));
  }
  override confirm() {
    const color = this.mixed;
    if (!this.canSubmit || !color) return;
    const contacts = this.strokesByPigment.slice();
    const last = this.best[this.art.id];
    // Base Game persists synchronously on confirm, and retains the first tie.
    if (!last || score(this.part.color, color) > last.rating)
      this.marks[this.art.id] = contacts;
    super.confirm();
    if (this.result) this.recent = { result: this.result, contacts };
  }
  private get recoverable() {
    const r = this.result;
    if (!r || this.finished || r.id !== this.art.id || this.hasSaved(r.id))
      return;
    const marks =
      this.recent?.result === r ? this.recent.contacts : this.marks[r.id];
    if (validBrush(marks, r)) return marks;
  }
  get canResume() {
    return !!this.recoverable;
  }
  // A friend link can open a second tab. Validate its saved recipes with
  // the same restore rules as a cold launch, without touching either dish.
  protected importProgress(raw: string) {
    if (!raw) return false;
    const other = new BrushRound(
      { read: () => raw, write() {} },
      this.works as Order[],
    );
    let changed = false;
    for (const [id, r] of Object.entries(other.best)) {
      const mine = this.best[id];
      if (mine && mine.rating >= r.rating) continue;
      this.best[id] = r;
      if (validBrush(other.marks[id], r)) this.marks[id] = other.marks[id];
      else delete this.marks[id];
      changed = true;
    }
    for (const saved of other.saved.slice().reverse()) {
      if (this.hasSaved(saved.id)) continue;
      this.saved.unshift(saved);
      changed = true;
    }
    return changed;
  }
  // A daily colour or a friend's question may interrupt a half-finished
  // dish. Keep one in-memory snapshot, without writing finger paths to disk.
  protected holdBrush() {
    const weights = this.counts.slice(),
      contacts = this.strokesByPigment.slice();
    const color = this.mixed,
      previous = this.previousVerdict,
      recent = this.recent,
      result = this.result;
    return () => {
      this.empty();
      this.counts = weights;
      this.strokesByPigment.splice(0, contacts.length, ...contacts);
      this.restored = color ?? undefined;
      this.previousVerdict = previous;
      this.recent = recent;
      this.result = result;
    };
  }
  resumeMix() {
    const r = this.result,
      marks = this.recoverable;
    if (!r || !marks) return false;
    this.empty();
    this.result = undefined;
    this.previousVerdict = r;
    this.counts = r.counts.slice();
    this.strokesByPigment.splice(0, marks.length, ...marks);
    this.restored = r.color;
    return true;
  }
}
