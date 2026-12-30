import { Game, pigments, score, type Recipe, type Store } from "./core.ts";
import type { Order } from "./mama.ts";

// A full dish dilutes earlier doses and older saves may use fractional doses.
// Keep actual stroke counts alongside the best result for accurate restoration.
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

// Game.add sends zero travel at first contact. The shared reference engine
// also accepts travel for historical studio replays. In play, subsequent
// movement only draws the path in Mixing.
export class SingleDoseGame extends Game {
  override extendStroke(i: number, distance: number) {
    if (distance === 0) super.extendStroke(i, 0);
  }
}

export class BrushRound extends SingleDoseGame {
  // Preview on a separate, unsaved dish. Reuse the real one-dose and
  // capacity rules without touching the player's brush or undo snapshot.
  private readonly swatch = new SingleDoseGame();
  previewTap(i: number) {
    if (
      this.done ||
      this.finished ||
      !Number.isInteger(i) ||
      i < 0 ||
      i >= pigments.length ||
      this.strokesByPigment.reduce((sum, n) => sum + n, 0) >= 99
    )
      return null;
    const trial = this.swatch;
    trial.art = this.art;
    trial.counts = this.counts.slice();
    trial.strokesByPigment.splice(0, pigments.length, ...this.strokesByPigment);
    trial.add(i);
    return trial.mixed;
  }
  private marks: Marks;
  private recent?: { result: Recipe; contacts: number[] };
  private restored?: string;
  previousVerdict?: Recipe;
  constructor(store: Store, batch: Order[]) {
    const marks: Marks = Object.create(null);
    super(remember(store, marks), batch);
    this.marks = marks;
  }
  override get mixed() {
    return this.restored ?? super.mixed;
  }
  override empty() {
    super.empty();
    this.previousVerdict = undefined;
    this.restored = undefined;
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
    this.restored = undefined;
    super.add(i);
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
