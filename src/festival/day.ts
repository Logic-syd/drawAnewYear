import { localKeyFor } from "../edition.ts";
import type { Store, Recipe } from "../core.ts";
import type { Order } from "../mama.ts";
import { localDay } from "../trial/records.ts";

export type Invitation = { kind: "friend"; id: string; rating?: number };
export type Challenge = Invitation | { kind: "daily"; id: string; day: number };
export const calendarKey = localKeyFor("nian.cloak.calendar.1");
export const publicGame = "https://logic-syd.github.io/drawAnewYear/";

// Only deck ids and an optional score in tenths are meaningful. A score in
// a URL is a friendly comparison. It is never a player's score or a save.
export function invitation(
  query: unknown,
  deck: readonly Order[],
): Invitation | undefined {
  if (!query || typeof query !== "object") return;
  const { challenge, mark } = query as Record<string, unknown>;
  if (typeof challenge !== "string" || !deck.some((a) => a.id === challenge))
    return;
  const entry: Invitation = { kind: "friend", id: challenge };
  if (typeof mark === "string" && /^(0|[1-9]\d{0,2}|1000)$/.test(mark))
    entry.rating = Number(mark) / 10;
  return entry;
}
export function shareQuery(id: string, score?: number) {
  return (
    "challenge=" +
    encodeURIComponent(id) +
    (score === undefined ? "" : "&mark=" + Math.round(score * 10))
  );
}
export function shareTitle(art: Order, score?: number) {
  const name = art.parts[0].name;
  if (score === undefined)
    return "妈看中了画里的" + name + "，你能调出原色吗？";
  const result = score.toFixed(1) + "%";
  if (score >= 99)
    return "这件" + name + "，妈给了 " + result + "！你也来试试？";
  if (score >= 98)
    return "妈的红包都掏一半了！" + result + "，你能补到 99% 吗？";
  if (score >= 90)
    return "我给妈染的" + name + "只得了 " + result + "，换你来！";
  return "妈说要退货！" + result + "，快来救救这件" + name + "！";
}
export const stampWords = ["福", "禄", "寿", "喜", "财", "安", "春"];
export type Stamp = { day: number; id: string; score: number; color: string };
export type CalendarState = {
  day: number;
  art?: Order;
  stamp?: Stamp;
  week: (Stamp | undefined)[];
  streak: number;
  total: number;
  local: boolean;
};
export function dateWord(day: number) {
  const d = new Date(day * 86400000);
  return d.getUTCMonth() + 1 + "月" + d.getUTCDate() + "日";
}
export class Daybook {
  private store: Store;
  private now: () => number;
  private deck: readonly Order[];
  private pick?: { day: number; id: string };
  private stamps = new Map<number, Stamp>();
  local = true;
  constructor(deck: readonly Order[], store: Store, now = Date.now) {
    this.store = store;
    this.now = now;
    this.deck = deck;
    this.read();
  }
  private read() {
    try {
      const raw = this.store.read();
      if (!raw) return;
      const saved = JSON.parse(raw);
      const valid = (r: any) =>
        Number.isInteger(r?.day) &&
        r.day >= 0 &&
        r.day <= 200000 &&
        this.deck.some((a) => a.id === r.id);
      if (valid(saved?.pick))
        this.pick = { day: saved.pick.day, id: saved.pick.id };
      if (Array.isArray(saved?.stamps))
        for (const r of saved.stamps.slice(-740)) {
          if (
            !valid(r) ||
            !Number.isInteger(r.score) ||
            r.score < 0 ||
            r.score > 1000 ||
            typeof r.color !== "string" ||
            !/^#[\da-f]{6}$/i.test(r.color)
          )
            continue;
          const old = this.stamps.get(r.day);
          if (!old || old.score < r.score)
            this.stamps.set(r.day, {
              day: r.day,
              id: r.id,
              score: r.score,
              color: r.color,
            });
        }
    } catch {
      this.local = false;
    }
  }
  private save() {
    try {
      const stamps = [...this.stamps.values()]
        .sort((a, b) => a.day - b.day)
        .slice(-740);
      this.store.write(JSON.stringify({ pick: this.pick, stamps }));
      this.local = true;
    } catch {
      this.local = false;
    }
  }
  get day() {
    return localDay(this.now());
  }
  private selected(day: number, saved: (id: string) => boolean) {
    const record =
      this.stamps.get(day) ??
      (this.pick?.day === day && !saved(this.pick.id) ? this.pick : undefined);
    if (record) return this.deck.find((a) => a.id === record.id);
    const start =
      ((day % this.deck.length) + this.deck.length) % this.deck.length;
    // The canonical (not shuffled) deck makes the calendar reproducible.
    // If this piece is in the album, find a fresh one instead.
    const available = Array.from(
      { length: this.deck.length },
      (_, i) => this.deck[(start + i) % this.deck.length],
    ).filter((a) => !saved(a.id));
    const recent = new Set(
      [...this.stamps.values()]
        .filter((r) => r.day < day && r.day >= day - 6)
        .map((r) => r.id),
    );
    const art =
      available.find((a) => !recent.has(a.id)) ??
      available.find((a) => this.stamps.get(day - 1)?.id !== a.id) ??
      available[0];
    if (art) {
      this.pick = { day, id: art.id };
      this.save();
    }
    return art;
  }
  state(saved: (id: string) => boolean): CalendarState {
    const day = this.day;
    this.read();
    const art = this.selected(day, saved),
      stamp = this.stamps.get(day);
    const end = stamp ? day : day - 1;
    let streak = 0;
    while (this.stamps.has(end - streak)) streak++;
    return {
      day,
      art,
      stamp,
      streak,
      total: this.stamps.size,
      local: this.local,
      week: Array.from({ length: 7 }, (_, i) => this.stamps.get(day - 6 + i)),
    };
  }
  stamp(result: Recipe, saved: (id: string) => boolean, entry?: Challenge) {
    if (entry?.kind === "daily" && entry.day !== this.day) return false;
    const { day, art, stamp } = this.state(saved);
    if (art?.id !== result.id) return false;
    const score = Math.round(result.rating * 10);
    if (stamp && stamp.score >= score) return false;
    this.stamps.set(day, { day, id: result.id, score, color: result.color });
    this.save();
    return !stamp;
  }
}
