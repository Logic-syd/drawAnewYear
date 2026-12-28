import { Game, strokeWindow, type Recipe, type Store } from "./core.ts";
import { BrushRound } from "./brushRound.ts";
import type { Order } from "./mama.ts";

// A practice sheet, never inserted into a shuffled deck, daily or invitation.
// Source and coordinates in docs/sources.md.
export const lesson: Order = {
  id: "T00",
  title: "汉宫春晓图",
  credit: "明 · 仇英《汉宫春晓图》局部",
  w: 258,
  h: 295,
  focus: [28, 44, 225, 222],
  note: "画师提着笔，正给红衣女子画像。\n仔细瞧，画板上也有她的小像。",
  location: "画师对面女子的红衫",
  parts: [
    {
      name: "朱红外衫",
      color: "#DE412E",
      x: 69,
      y: 142,
      sample: [83, 128],
      r: 12,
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
  private lightOnly = false;
  constructor() {
    // All scoring, marks, cancellation and reset use the ordinary brush.
    super({ read: () => "", write() {} }, [lesson]);
  }
  override add(i: number) {
    const step = guideStep(this);
    if (i !== step.pigment || i < 0) return;
    this.lightOnly = step.light;
    super.add(i);
  }
  override extendStroke(i: number, distance: number) {
    super.extendStroke(i, this.lightOnly ? 0 : distance);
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
// Use cumulative pigment amounts, not a fixed sequence of taps. The first
// six long strokes can each add two units. Never overfill a teaching step.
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
      light: true,
      pick: "",
      action: "调好啦，给妈妈瞧瞧！",
      quote: "这件红衫，和画里那件像不像？",
    };
  const [pigment, amount] = stages[phase],
    left = amount - game.counts[pigment];
  const touches = game.strokesByPigment.reduce((n, x) => n + x, 0);
  const light = left === 1 || touches >= strokeWindow.min - 1;
  // Show the light-tap count before the first contact of each colour.
  // A long stroke can cover two taps, so count down by paint, not touches.
  const start = phase === 2 ? stages[0][1] : 0;
  const taps = "轻点" + "零一两三四五六七"[left] + "下";
  const action = (game.counts[pigment] === start ? "在碟里" : "再") + taps;
  const pick = ["先蘸朱砂", "换蛤粉", "再蘸朱砂"][phase] + "，" + action;
  const quote = [
    touches ? "瞧，衣裳跟着变色了！" : "就是这抹红！咱们也调一碟。",
    game.counts[6] ? "看，添了白，红色就浅了。" : "先别急，试试往红里加点白。",
    "比比两边，是不是还差点红？",
  ][phase];
  return { pigment, light, pick, action, quote };
}
