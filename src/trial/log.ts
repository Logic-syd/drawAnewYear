import {
  blankReport,
  bin,
  cardRecord,
  decodeReport,
  encodeReport,
  localDay,
  randomId,
  type Report,
  type Activity,
  activityRecord,
} from "./records.ts";
import type { Store } from "../core.ts";
export type TrialEvent =
  | "view"
  | "stroke"
  | "submit"
  | "resume"
  | "reset"
  | "advance"
  | "collect"
  | "spill"
  | "summary";
export type TrialActions = {
  event: (kind: TrialEvent, id: string, rating?: number) => void;
  open: () => void;
  activity?: (kind: Activity) => void;
  suspend?: () => () => void;
};
const visitGap = 30 * 60 * 1000;
const idleLimit = 60000;
// Only the local working state has a last-action clock. It never leaves the device.
export class TrialLog {
  private readonly ids: ReadonlySet<string>;
  private readonly store: Store;
  private readonly now: () => number;
  private readonly changed: () => void;
  private seen = new Set<string>();
  private last = -1;
  private clock?: number;
  private elapsed = 0;
  private card = "";
  private inDish = false;
  private pending: "none" | "near" | "back" | "painted" = "none";
  private prior: boolean;
  private makeID: () => string;
  private active = false;
  private current?: Report;
  local = true;
  constructor(
    ids: ReadonlySet<string>,
    store: Store,
    prior: boolean,
    changed = () => {},
    now = Date.now,
    makeID = randomId,
  ) {
    this.ids = ids;
    this.store = store;
    this.prior = prior;
    this.now = now;
    this.makeID = makeID;
    this.changed = changed;
    try {
      const raw = store.read();
      if (!raw) return;
      const saved = JSON.parse(raw);
      const r = decodeReport(saved.report, ids);
      if (
        !Number.isSafeInteger(saved.last) ||
        saved.last < 0 ||
        !Number.isSafeInteger(saved.elapsed) ||
        saved.elapsed < 0 ||
        !Array.isArray(saved.seen) ||
        saved.seen.length > ids.size ||
        saved.seen.some((id: string) => !ids.has(id) || !r.cards[id]?.submitted)
      )
        return;
      const seen = new Set<string>(saved.seen);
      if (!r.depths[bin(seen.size)]) return;
      this.current = r;
      this.elapsed = saved.elapsed;
      this.last = saved.last;
      this.seen = seen;
    } catch {
      /* Stale notes do not affect progress. */
    }
  }
  get report() {
    return this.current;
  }
  get code() {
    return this.current ? encodeReport(this.current) : "";
  }
  // Keep the current dish's state local to this tab, but don't overwrite
  // newer totals when a friend reopens the link in another tab.
  updateFrom(next: TrialLog) {
    if (
      !next.current ||
      !this.current ||
      next.current.id !== this.current.id ||
      next.current.revision <= this.current.revision
    )
      return;
    this.current = next.current;
    this.last = next.last;
    this.seen = next.seen;
    this.elapsed = Math.max(this.elapsed, next.elapsed);
    if (this.active) this.clock = this.now();
  }
  private account(now: number) {
    if (this.clock !== undefined && this.current?.firstCollection === -1)
      this.elapsed += Math.min(idleLimit, Math.max(0, now - this.clock));
    this.clock = this.active ? now : undefined;
  }
  private touch() {
    const now = this.now(),
      day = localDay(now);
    this.account(now);
    const r = (this.current ??= blankReport(this.makeID(), day, this.prior));
    const before = r.lastDay,
      wasBack = r.returned;
    if (day === r.firstDay + 1) r.returned = true;
    r.lastDay = Math.max(r.lastDay, day);
    const fresh = this.last < 0 || now - this.last >= visitGap;
    if (fresh) {
      this.seen.clear();
      r.depths[0]++;
    }
    this.last = now;
    return {
      r,
      dirty: fresh || before !== r.lastDay || wasBack !== r.returned,
    };
  }
  private flush(changed = true) {
    if (!this.current) return;
    if (changed) this.current.revision++;
    try {
      this.store.write(
        JSON.stringify({
          report: this.code,
          last: this.last,
          elapsed: Math.round(this.elapsed),
          seen: [...this.seen],
        }),
      );
      this.local = true;
    } catch {
      this.local = false;
    }
    if (changed) this.changed();
  }
  visible(visible: boolean) {
    if (visible === this.active) return;
    this.active = visible;
    // A local clock checkpoint (pause, tab switch) isn't a new report.
    if (visible) this.flush(this.touch().dirty);
    else {
      this.account(this.now());
      this.flush(false);
    }
  }
  suspend() {
    const id = this.current?.id,
      card = this.card,
      pending = this.pending,
      inDish = this.inDish;
    this.card = "";
    this.pending = "none";
    this.inDish = false;
    return () => {
      if (this.current?.id !== id) return;
      this.card = card;
      this.pending = pending;
      this.inDish = inDish;
    };
  }
  activity(kind: Activity) {
    if (!this.active) return;
    const { r } = this.touch();
    const counts = (r.activity ??= activityRecord());
    if (kind === "answer" && counts.answer >= counts.friend) return;
    if (kind === "stamp" && counts.stamp >= r.lastDay - r.firstDay + 1) return;
    counts[kind]++;
    this.flush();
  }
  event(kind: TrialEvent, id: string, rating?: number) {
    if (!this.active || !this.ids.has(id)) return;
    if (
      kind === "submit" &&
      (rating === undefined ||
        !Number.isFinite(rating) ||
        rating < 0 ||
        rating > 100)
    )
      return;
    const { r, dirty } = this.touch();
    // Opening a score on the report card and immediately going back isn't a skip.
    if (kind === "summary" || (kind === "advance" && this.card !== id)) {
      this.card = "";
      this.pending = "none";
      this.inDish = false;
      if (dirty) this.flush();
      return;
    }
    const q = (r.cards[id] ??= cardRecord());
    if (id !== this.card || kind === "view") {
      this.pending = "none";
      this.card = id;
      this.inDish = false;
    }
    switch (kind) {
      case "view":
        q.views++;
        break;
      case "stroke":
        if (this.inDish) {
          if (dirty) this.flush();
          return;
        }
        q.started++;
        this.inDish = true;
        if (this.pending === "back") {
          q.continued++;
          this.pending = "painted";
        }
        break;
      case "submit": {
        // A player can return just to inspect the dish and submit it
        // unchanged. Keep the pending near miss, but don't count a retry.
        if (!this.inDish) {
          if (this.pending === "back") this.pending = "near";
          if (dirty) this.flush();
          return;
        }
        q.submitted++;
        if (!this.seen.has(id)) {
          r.depths[bin(this.seen.size)]--;
          this.seen.add(id);
          r.depths[bin(this.seen.size)]++;
          if (r.depths.reduce((a, b) => a + b, 0) === 1)
            r.firstDepth = this.seen.size;
        }
        if (this.pending === "painted") {
          q.resubmitted++;
          if (rating! >= 99) q.recovered++;
        }
        const near = rating! >= 98 && rating! < 99;
        if (near) q.near++;
        this.pending = near ? "near" : "none";
        this.inDish = false;
        break;
      }
      case "resume":
        q.resumed++;
        this.inDish = false;
        this.pending = this.pending === "near" ? "back" : "none";
        break;
      case "reset":
      case "spill":
      case "advance":
        if (kind === "reset") q.cleared++;
        if (kind === "spill") q.spill++;
        if (kind === "advance" && !q.saved && (rating ?? 0) < 99) q.skipped++;
        this.pending = "none";
        this.inDish = false;
        break;
      case "collect":
        if (q.saved) {
          if (dirty) this.flush();
          return;
        }
        q.saved = 1;
        if (r.firstCollection < 0)
          r.firstCollection = Math.round(this.elapsed / 1000);
        break;
    }
    this.flush();
  }
}
