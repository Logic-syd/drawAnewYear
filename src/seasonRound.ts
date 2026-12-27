// The gallery, ten-question edition and offline Studio all use the same
// Game. Only the longer playtest needs a colour-aware queue and an archive.
import { Game, type Recipe, type Store } from "./core.ts";
import { BrushRound } from "./brushRound.ts";
import type { Order } from "./mama.ts";
import type { Challenge } from "./festival/day.ts";

type Archive = Recipe & { title: string; name: string };
export type PlaySession = Game & {
  readonly paintingFirst?: boolean;
  readonly guiding?: boolean;
  archive?: Archive[];
  readonly nextId?: string;
  readonly canResume?: boolean;
  readonly fineBrush?: boolean;
  readonly previousVerdict?: Recipe;
  resumeMix?(): boolean;
  readonly challenge?: Challenge;
  readonly held?: boolean;
  enterChallenge?(challenge: Challenge): boolean;
  leaveChallenge?(): boolean;
  syncProgress?(raw: string): boolean;
};

function arrange(first: Order, rest: Order[]) {
  // Retain the game's randomly chosen opener. Reversing a section leaves
  // all its interior pairs intact, so only check the two new boundaries.
  const close = (a: Order, b: Order) =>
    a.separateFrom.includes(b.id) || b.separateFrom.includes(a.id);
  let best = rest,
    fewest = Infinity;
  for (let attempt = 0; attempt < 64; attempt++) {
    const order = [first, ...rest];
    if (attempt)
      for (let j = order.length - 1; j > 1; j--) {
        const k = 1 + Math.floor(Math.random() * j);
        [order[j], order[k]] = [order[k], order[j]];
      }
    let collisions = 0;
    for (let i = 1; i < order.length; i++) {
      if (!close(order[i - 1], order[i])) continue;
      const j = order.findIndex(
        (art, j) =>
          j > i &&
          !close(order[i - 1], art) &&
          (!order[j + 1] || !close(order[i], order[j + 1])),
      );
      if (j < 0) collisions++;
      else order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse());
    }
    if (collisions < fewest) {
      fewest = collisions;
      best = order.slice(1);
    }
    if (!fewest || rest.length < 2) break;
  }
  return best;
}

export class SeasonRound extends BrushRound {
  readonly paintingFirst = true;
  archive: Archive[] = [];
  private queue: Order[] = [];
  challenge?: Challenge;
  private suspended?: () => void;
  get held() {
    return !!this.suspended;
  }
  // Filter cards played outside the ordinary queue without losing the
  // interrupted card, or reordering the first submissions on the scorecard.
  private reconcile() {
    const rest = this.queue.filter((a) =>
      this.practicing ? !this.hasSaved(a.id) : !this.best[a.id],
    );
    if (rest.length !== this.queue.length) {
      this.queue = this.held ? rest : arrange(this.art as Order, rest);
    }
    if (this.practicing) return;
    const posted = Object.keys(this.best).map((id) =>
      this.works.find((a) => a.id === id)!,
    );
    const active = this.works.filter(
      (a) => !this.best[a.id] && !this.queue.includes(a as Order),
    );
    this.works.splice(
      0,
      this.works.length,
      ...posted,
      ...active,
      ...this.queue,
    );
  }
  syncProgress(raw: string) {
    if (!this.importProgress(raw)) return false;
    this.reconcile();
    return true;
  }
  override collect() {
    if (!this.hasSaved(this.art.id)) super.collect();
  }
  enterChallenge(challenge: Challenge) {
    if (this.challenge || this.overflow || this.hasSaved(challenge.id))
      return false;
    const target = this.works.find((a) => a.id === challenge.id);
    if (!target) return false;
    this.challenge = challenge;
    if (this.art === target && !this.finished) return true;
    const suspended = this.art,
      finished = this.finished,
      restore = this.holdBrush();
    this.suspended = () => {
      this.art = suspended;
      this.finished = finished;
      this.reconcile();
      this.retry();
      restore();
    };
    this.art = target;
    this.finished = false;
    this.result = undefined;
    this.empty();
    return true;
  }
  leaveChallenge() {
    if (!this.challenge) return false;
    this.challenge = undefined;
    const resume = this.suspended;
    this.suspended = undefined;
    resume?.();
    return true;
  }
  constructor(store: Store, batch: Order[]) {
    super(store, batch);
    this.prepare();
  }
  private prepare() {
    if (this.finished) return;
    const pending = (this.works as Order[]).filter(
      (a) =>
        a !== this.art &&
        (this.practicing ? !this.hasSaved(a.id) : !this.best[a.id]),
    );
    this.queue = arrange(this.art as Order, pending);
    // Keep the scorecard in order of first submission even during practice.
    if (!this.practicing)
      this.works.splice(this.index + 1, pending.length, ...this.queue);
  }
  get nextId() {
    if (this.held) return undefined;
    return this.queue[0]?.id;
  }
  override get lastQuestion() {
    return this.queue.length === 0;
  }
  override advance() {
    if (!this.canAdvance) return;
    if (this.challenge) {
      const returnOnly = this.held;
      this.leaveChallenge();
      if (returnOnly) return;
    }
    const next = this.queue.shift();
    if (next) {
      this.art = next;
      this.current = 0;
    } else this.finished = true;
    this.retry();
  }
  override restart() {
    if (!this.finished || this.allSaved) return;
    super.restart();
    this.prepare();
  }
}
