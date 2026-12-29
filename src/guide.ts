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
      // Colour from the original study. Coordinates follow the display scan.
      color: "#DE412E",
      x: 222,
      y: 456,
      sample: [266, 410],
      r: 38,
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
        this.card ??= new Game({ read: () => data, write() {} }, [
          lesson,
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

// A little vermilion, lighten with shell white, then bring the red back.
// Cumulative targets: two red strokes, four white, then seven more red.
const stages = [
  [0, 2],
  [6, 4],
  [0, 9],
] as const;
export function guideStep(game: Game) {
  const phase = stages.findIndex(([i, n]) => game.counts[i] < n);
  if (phase === -1)
    return {
      pigment: -1,
      pick: "",
      action: "调好啦，给妈妈瞧瞧！",
      quote: "这件红衫，和画里那件像不像？",
    };
  const [pigment, amount] = stages[phase],
    left = amount - game.counts[pigment];
  const touches = game.strokesByPigment.reduce((n, x) => n + x, 0);
  const start = phase === 2 ? stages[0][1] : 0;
  const taps = "轻点" + "零一两三四五六七"[left] + "下";
  const action = (game.counts[pigment] === start ? "在碟里" : "再") + taps;
  const pick = ["先蘸朱砂", "换蛤粉", "再蘸朱砂"][phase] + "，" + action;
  const quote = [
    touches ? "瞧，衣裳跟着变色了！" : "就是这抹红！咱们也调一碟。",
    game.counts[6] ? "看，添了白，红色就浅了。" : "先别急，试试往红里加点白。",
    "比比两边，是不是还差点红？",
  ][phase];
  return { pigment, pick, action, quote };
}
