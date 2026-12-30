import { Game, type Recipe, type Store } from "./core.ts";
import { BrushRound } from "./brushRound.ts";
import type { Order } from "./mama.ts";

// A practice sheet, never inserted into a shuffled deck, daily or invitation.
// Source and coordinates in docs/sources.md.
export const lesson: Order = {
  id: "T00",
  title: "汉宫春晓图",
  credit: "明 · 仇英《汉宫春晓图》局部",
  w: 826,
  h: 944,
  focus: [90, 141, 720, 710],
  note: "红衣女子在画里出现了两次，找到了吗？\n古人给人画像，也叫“写真”。",
  location: "画师对面女子的红衫",
  parts: [
    {
      name: "朱红外衫",
      // Median RGB of the 25×25 red sleeve patch in cloak/T00.jpg.
      color: "#C2332D",
      x: 181,
      y: 393,
      sample: [181, 393],
      r: 28,
    },
  ],
  measuredOpening: true,
  piece: "vine",
  separateFrom: [],
  question: "画师对面那件红衫，妈穿着也喜庆吧？",
  success: "这手艺，妈可要穿出去显摆了！",
  miss: "再瞧一眼，妈要画里那抹红。",
};

export class Tutorial extends BrushRound {
  readonly paintingFirst = true;
  readonly guiding = true;
  constructor() {
    // All scoring, marks, cancellation and reset use the ordinary brush.
    super({ read: () => "", write() {} }, [lesson]);
  }
  override add(i: number) {
    const step = guideStep(this);
    if (i !== step.pigment || i < 0) return;
    super.add(i);
  }
  override confirm() {
    if (guideStep(this).pigment === -1) super.confirm();
  }
}

// The keepsake belongs to the practice sheet. Never count it towards the
// album total, badge, daily streak or any result on the tester dashboard.
export class GuideProgress {
  first = true;
  card?: Recipe;
  private storage: Store;
  constructor(storage: Store) {
    this.storage = storage;
    this.refresh();
  }
  refresh() {
    try {
      const data = this.storage.read();
      this.first = !data;
      if (data && data !== "1") {
        // Old keepsakes used the earlier scan. Validate against that
        // target only on read, never for a new attempt.
        const store = { read: () => data, write() {} };
        this.card ??=
          new Game(store, [lesson]).saved[0] ??
          new Game(store, [
            {
              ...lesson,
              parts: [{ ...lesson.parts[0], color: "#DE412E" }],
            },
          ]).saved[0];
      }
    } catch {
      /* No persistent storage available. */
    }
  }
  finish(card?: Recipe) {
    // A second tab may have collected the keepsake while this one was open.
    if (!card) this.refresh();
    this.first = false;
    if (card) this.card = card;
    try {
      if (card) this.storage.write(JSON.stringify({ saved: [card] }));
      else if (!this.storage.read()) this.storage.write("1");
      return true;
    } catch {
      return false;
    }
  }
}

// Build a red base before adding white. Each successive touch of rouge
// closes the remaining gap in both the regular and experimental mixers.
const stages = [
  [0, 4, "先蘸朱砂"],
  [6, 1, "换蛤粉"],
  [4, 3, "换胭脂"],
] as const;
export function guideStep(game: Game) {
  const phase = stages.findIndex(([i, n]) => game.counts[i] < n);
  if (phase === -1)
    return {
      pigment: -1,
      pick: "",
      action: "调好啦，给妈妈瞧瞧！",
      quote: "两抹红快连成一片了！",
    };
  const [pigment, amount, instruction] = stages[phase],
    left = amount - game.counts[pigment];
  const taps = "轻点" + "零一两三四"[left] + "下";
  const action = (left === amount ? "在碟里" : "再") + taps;
  const pick = instruction + "，" + action;
  const quote = [
    game.counts[0]
      ? "多攒点朱砂，待会儿加白才不会太浅。"
      : "先用朱砂打底，调出红衫的颜色。",
    "瞧左边，咱们的红还暗了点。",
    left === 1 ? "就差一点了，再添一笔胭脂。" : "有点偏橙，添点胭脂往回收。",
  ][phase];
  return { pigment, pick, action, quote };
}
