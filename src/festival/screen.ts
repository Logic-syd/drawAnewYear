import type { Order } from "../mama.ts";
import type { Store, Recipe } from "../core.ts";
import { brush, type Ctx } from "../brush.ts";
import { drawPiece, verdict } from "../cloak.ts";
import type { PlaySession } from "../seasonRound.ts";
import type { TrialActions } from "../trial/log.ts";
import {
  Daybook,
  type CalendarState,
  type Stamp,
  type Challenge,
  type Invitation,
  dateWord,
  stampWords,
  invitation,
} from "./day.ts";
import {
  blossom,
  poster,
  seal,
  type Card,
  type ShareTools,
  type Modules,
} from "./card.ts";

type Hit = (x: number, y: number, w: number, h: number, fn: () => void) => void;
type Hooks = {
  enter: (challenge: Challenge) => boolean;
  leave: () => void;
  book: () => void;
  paint: () => void;
  picture: () => CanvasImageSource | undefined;
  photo: (id: string, done: (image?: CanvasImageSource) => void) => void;
};
type ShareResult = Pick<Recipe, "id" | "rating" | "color">;
function stampResult({ id, color, score }: Stamp): ShareResult {
  return { id, color, rating: score / 10 };
}
type SharePage = {
  kind: "share";
  card: Card;
  code?: Modules;
  photo?: "loading" | "failed";
  date?: string;
  fromDay?: boolean;
};
type Page =
  { kind: "day" } | { kind: "friend"; request: Invitation } | SharePage;
const red = "#af211d",
  paper = "#fff7e6",
  dark = "#123f3d",
  bronze = "#865329",
  gold = "#ce9854",
  light = "#ffe5ab";

export class Festival {
  private readonly game: PlaySession;
  private readonly deck: readonly Order[];
  private readonly book: Daybook;
  private readonly tools: ShareTools;
  private hooks?: Hooks;
  private notes?: TrialActions;
  private current?: Page;
  private status = "";
  private busy = false;
  private acted = false;
  private calendar: CalendarState;
  private answered = false;
  private opened = false;
  constructor(
    game: PlaySession,
    deck: readonly Order[],
    store: Store,
    tools: ShareTools,
    query?: unknown,
    now = Date.now,
  ) {
    this.game = game;
    this.deck = deck;
    this.tools = tools;
    this.book = new Daybook(deck, store, now);
    this.calendar = this.book.state((id) => game.hasSaved(id));
    const entry = invitation(query, this.deck);
    if (entry && !game.enterChallenge?.(entry))
      this.current = { kind: "friend", request: entry };
  }
  bind(hooks: Hooks, notes?: TrialActions) {
    this.hooks = hooks;
    this.notes = notes;
    this.ready();
  }
  ready() {
    if (!this.opened && this.game.challenge?.kind === "friend") {
      this.opened = true;
      this.notes?.activity?.("friend");
    }
  }
  get isOpen() {
    return !!this.current;
  }
  get shareCard() {
    return this.current?.kind === "share" ? this.current.card : undefined;
  }
  get cover() {
    if (this.shareCard) return this.shareCard;
    const picture = this.hooks?.picture();
    // The system share menu may also be opened on an invitation or a
    // calendar. It should refer to that piece, never to the parked dish.
    const day = this.current?.kind === "day" ? this.refresh() : undefined;
    const page = this.current;
    const art =
      page?.kind === "friend"
        ? this.deck.find((a) => a.id === page.request.id)
        : day?.art;
    if (art) {
      const dye = day?.stamp
        ? { color: day.stamp.color, rating: day.stamp.score / 10 }
        : undefined;
      return {
        art,
        dye,
        picture: art.id === this.game.art.id ? picture : undefined,
      };
    }
    return this.game.result
      ? this.cardFor(this.game.result, picture)
      : { art: this.game.art as Order, picture };
  }
  get stamped() {
    return !!this.refresh().stamp;
  }
  private refresh(force = false) {
    if (force || this.book.day !== this.calendar.day)
      this.calendar = this.book.state((id) => this.game.hasSaved(id));
    return this.calendar;
  }
  onShow(query?: unknown) {
    this.refresh(true);
    const req = invitation(query, this.deck);
    const old = this.game.challenge;
    if (
      req &&
      !(
        old?.kind === "friend" &&
        req.id === old.id &&
        req.rating === old.rating
      )
    ) {
      this.open({ kind: "friend", request: req });
    }
    this.hooks?.paint();
  }
  private open(page?: Page) {
    this.current = page;
    this.status = "";
    this.busy = false;
    this.acted = false;
  }
  close() {
    this.open(
      this.current?.kind === "share" && this.current.fromDay
        ? { kind: "day" }
        : undefined,
    );
  }
  openDay() {
    this.refresh(true);
    this.notes?.activity?.("today");
    this.open({ kind: "day" });
  }
  start(req: Challenge) {
    if (this.game.hasSaved(req.id)) return;
    if (req.kind === "daily" && this.book.day !== req.day) {
      this.refresh(true);
      return;
    }
    this.close();
    this.answered = false;
    this.opened = false;
    this.hooks?.enter(req);
  }
  submit(result: Recipe) {
    if (this.game.challenge?.kind === "friend" && !this.answered) {
      this.answered = true;
      this.notes?.activity?.("answer");
    }
    if (
      this.book.stamp(
        result,
        (id) => this.game.hasSaved(id),
        this.game.challenge,
      )
    ) {
      this.notes?.activity?.("stamp");
    }
    this.refresh(true);
  }
  get caption() {
    const ch = this.game.challenge;
    if (ch?.kind === "daily") return dateWord(ch.day);
    if (ch?.kind === "friend")
      return ch.rating !== undefined
        ? "好友 " + ch.rating.toFixed(1) + "%"
        : "同题挑战";
    return "";
  }
  outcome() {
    const g = this.game,
      ch = g.challenge,
      result = g.result;
    if (!ch || !result) return;
    if (ch.kind === "daily") {
      return ch.day !== this.book.day
        ? dateWord(ch.day) + " · " + g.part.name
        : "今日已盖印 · 连续 " + this.refresh().streak + " 天";
    }
    if (ch.rating === undefined) return "好友同题 · " + g.part.name;
    const gap = Math.round(result.rating * 10) - Math.round(ch.rating * 10);
    return gap === 0
      ? "打成平手！这回请妈当裁判"
      : gap > 0
        ? "比好友高 " + (gap / 10).toFixed(1) + " 分，妈可看见了！"
        : "还差 " + (-gap / 10).toFixed(1) + " 分追上好友";
  }
  cardFor(
    result: ShareResult,
    picture?: CanvasImageSource,
    reply?: string,
  ): Card {
    const art = this.deck.find((a) => a.id === result.id)!;
    return {
      art,
      dye: { color: result.color, rating: result.rating },
      picture,
      line: reply ?? verdict(result.rating, 0, art).line,
    };
  }
  showCard(
    result: ShareResult,
    picture?: CanvasImageSource,
    reply?: string,
    date?: string,
  ) {
    const card = this.cardFor(result, picture, reply);
    const page: Page = {
      kind: "share",
      card,
      code: this.tools.matrix?.(card),
      date,
      fromDay: this.current?.kind === "day",
    };
    this.open(page);
    this.notes?.activity?.("card");
    if (!picture) this.fetchPhoto(page);
  }
  private fetchPhoto(page: SharePage) {
    page.photo = "loading";
    this.hooks?.photo(page.card.art.id, (img) => {
      if (this.current !== page) return;
      page.card.picture = img;
      page.photo = img ? undefined : "failed";
      this.hooks?.paint();
    });
  }
  private send(action: "invite" | "save" | "copy") {
    const page = this.current;
    const handle = this.tools[action];
    if (page?.kind !== "share" || page.photo || this.busy || !handle) return;
    this.busy = true;
    this.acted = true;
    this.notes?.activity?.(action === "save" ? "save" : "invite");
    this.status = action === "save" ? "正在装裱…" : "";
    const finish = (s: string) => {
      if (this.current !== page) return;
      this.status = s;
      this.busy = false;
      this.hooks?.paint();
    };
    try {
      handle(page.card).then(finish, () => finish("本次没完成，可以再试一次"));
    } catch {
      finish("本次没完成，可以再试一次");
    }
  }
  // Above the picture, with a separate touch target from the paint surface.
  badge(c: Ctx, x: number, y: number, k: number, hit: Hit) {
    const { box, at, text, path } = brush(c);
    const ch = this.game.challenge;
    const stamped = !ch && this.stamped;
    const label = ch
      ? this.game.held
        ? "回原题"
        : "回常规"
      : stamped
        ? "今日已印"
        : "今日一色";
    at(x, y, k, () => {
      box(0, 0, 99, 36, 18, "#781911a8", "#efc479", 1.25);
      if (ch)
        path(
          "M24 13L14 13L18 9 M14 13L18 17 M23 13Q30 19 24 24L16 24",
          "",
          light,
          1.9,
        );
      else if (stamped) blossom(c, 18, 18, 9, "#f7cf71");
      else {
        box(10, 11, 16, 15, 2, "", light, 1.4);
        path(
          "M10 15L26 15 M14 9L14 12 M22 9L22 12 M14 19L17 19 M20 19L23 19 M14 22L17 22",
          "",
          light,
          1.6,
        );
      }
      text(label, 60, 18.5, 14, light, true, true);
    });
    hit(x - 3 * k, y - 7 * k, 105 * k, 50 * k, () =>
      ch ? this.hooks?.leave() : this.openDay(),
    );
  }
  draw(c: Ctx, width: number, height: number, hit: Hit) {
    const page = this.current;
    if (!page) return;
    const { at, box, text, path, oval } = brush(c);
    const H = page.kind === "share" ? 620 : page.kind === "day" ? 540 : 389;
    const k = Math.min((width - 20) / 350, (height - 16) / H, 1.22);
    const X = (width - 350 * k) / 2,
      Y = (height - H * k) / 2;
    const tap: Hit = (x, y, w, h, fn) =>
      hit(X + x * k, Y + y * k, w * k, h * k, fn);
    const button = (
      x: number,
      y: number,
      w: number,
      label: string,
      fn: () => void,
      main = false,
    ) => {
      box(
        x,
        y,
        w,
        45,
        8,
        main ? red : "#f5ead2",
        main ? "#951a16" : "#b78955",
        1,
      );
      if (main) box(x + 4, y + 4, w - 8, 37, 5, "", "#ebba78", 0.8);
      text(
        label,
        x + w / 2,
        y + 22.5,
        Math.min(16, (w - 10) / label.length),
        main ? paper : dark,
        true,
        true,
      );
      tap(x, y, w, 45, fn);
    };
    box(0, 0, width, height, 0, "#360c0aba");
    at(X, Y, k, () => {
      box(0, 0, 350, H, 14, paper, "#eec676", 2);
      box(6, 6, 338, H - 12, 9, "", gold, 1);
      blossom(c, 26, 29, 8, red);
      const heading =
        page.kind === "share"
          ? page.date
            ? page.date + "的年签"
            : "给朋友的年签"
          : page.kind === "day"
            ? "今日一色"
            : "好友比色";
      text(heading, 46 + heading.length * 10.5, 29, 21, red, true, true);
      text("返回", 307, 30, 15, dark, true, true);
      tap(265, 5, 75, 47, () => this.close());
      path("M20 53L330 53", "", "#dbc391", 1);
      if (page.kind === "share") {
        at(20, 63, 310 / 360, () => poster(c, page.card, page.code));
        if (page.photo) {
          if (page.photo === "loading")
            text("正把原画装裱到年签上…", 175, 569, 16, bronze, true, true);
          else {
            text("原画没打开，年签还在这儿", 175, 539, 14, bronze, true, true);
            button(
              17,
              556,
              316,
              "重试加载原画",
              () => this.fetchPhoto(page),
              true,
            );
          }
          return;
        }
        const tip = page.code
          ? "先存年签再发图，也能直接发链接"
          : "转发卡片能挑战同题，保存年签只存图片";
        const help = this.status || (this.acted ? "可以换个方式分享" : tip);
        text(
          help,
          175,
          539,
          Math.min(13, 316 / help.length),
          bronze,
          true,
          true,
        );
        const copy = !!this.tools.copy;
        button(17, 556, copy ? 92 : 143, "保存年签", () => this.send("save"));
        if (copy) button(116, 556, 93, "复制链接", () => this.send("copy"));
        button(
          copy ? 216 : 169,
          556,
          copy ? 117 : 164,
          this.tools.inviteLabel,
          () => this.send("invite"),
          true,
        );
        return;
      }
      const daily = page.kind === "day";
      const cal = this.refresh();
      const art = daily
        ? cal.art
        : this.deck.find((a) => a.id === page.request.id);
      const saved = this.game.saved.find((r) => r.id === art?.id);
      // A later round can enter the album without beating the day's best.
      const today =
        daily && cal.stamp && cal.stamp.id === art?.id
          ? stampResult(cal.stamp)
          : undefined;
      const name = art?.parts[0]?.name;
      const dye = art?.parts[0].color ?? "#fff9ed";
      const line = daily
        ? dateWord(cal.day) + "　·　" + (cal.stamp ? "今日已印" : "一日一色")
        : page.request.rating === undefined
          ? "朋友请你调同一件新衣"
          : "好友调到了 " + page.request.rating.toFixed(1) + "%";
      text(line, 175, 79, 16, bronze, true, true);
      box(19, 101, 312, 158, 9, dark, "#c6984c", 1);
      oval(103, 180, 67, 67, "#285450", "#c8a667", 0.9);
      if (art) {
        at(103, 103, 0.675, () =>
          drawPiece(
            c,
            art.piece ?? art.id,
            today?.color ?? saved?.color ?? dye,
          ),
        );
        const title = "《" + art.title + "》";
        text(
          title,
          252,
          131,
          Math.min(13, 145 / title.length),
          light,
          true,
          true,
        );
        text(name!, 251, 167, 20, paper, true, true);
        box(203, 191, 96, 24, 7, dye, "#f7dfb099", 1);
        text("画中原色", 251, 234, 12, light, false, true);
      } else {
        seal(c, 103, 180, "新衣齐了", 1.9);
        text("一柜子中国色", 244, 165, 18, light, true, true);
        text("都收进丹青谱啦", 244, 199, 15, paper, true, true);
      }
      if (!daily) {
        text(
          saved
            ? "这件已入丹青谱，" + saved.rating.toFixed(1) + "%！"
            : this.game.challenge
              ? "换一道挑战，原来的普通题还留着。"
              : "原来的那碟颜色，先给你留着。",
          175,
          292,
          15,
          dark,
          true,
          true,
        );
        button(
          19,
          321,
          312,
          saved ? "晒我的年签" : "我来挑战",
          () => (saved ? this.showCard(saved) : this.start(page.request)),
          true,
        );
        return;
      }
      const tip = this.game.allSaved
        ? "新衣齐了，挑一件晒给亲友吧！"
        : cal.stamp
          ? "今天调到 " +
            (cal.stamp.score / 10).toFixed(1) +
            "%，明天再添一色！"
          : art
            ? "交卷盖日印，调到 99% 可收藏。"
            : "打开丹青谱，挑一件晒给朋友。";
      text(tip, 175, 284, 15, dark, true, true);
      text(
        "近七日　·　连续 " + cal.streak + " 天　·　共 " + cal.total + " 天",
        175,
        326,
        15,
        bronze,
        true,
        true,
      );
      for (let i = 0; i < 7; i++) {
        const x = 42 + i * 44,
          s = cal.week[i];
        const d = new Date((cal.day - 6 + i) * 86400000);
        if (s) {
          box(x - 17, 356, 34, 35, 6, s.color, "#ad8b59", 1);
          const bright =
            parseInt(s.color.slice(1, 3), 16) * 0.3 +
              parseInt(s.color.slice(3, 5), 16) * 0.59 +
              parseInt(s.color.slice(5, 7), 16) * 0.11 >
            150;
          const fg = bright ? "#33170f" : "#fff7dd";
          box(x - 14, 359, 28, 29, 4, "", fg, 0.8);
          text(stampWords[s.day % 7], x, 374, 19, fg, true, true);
          tap(x - 21, 348, 42, 76, () =>
            this.showCard(
              stampResult(s),
              undefined,
              undefined,
              dateWord(s.day),
            ),
          );
        } else {
          box(x - 16, 357, 32, 33, 6, "#f4e9d2", i === 6 ? red : "#dac29b", 1);
          blossom(c, x, 374, 7, i === 6 ? red : "#dcc49c");
        }
        text(
          i === 6 ? "今日" : d.getUTCMonth() + 1 + "/" + d.getUTCDate(),
          x,
          410,
          12,
          i === 6 ? red : bronze,
          true,
        );
      }
      text(
        !cal.local
          ? "日印暂时只在本次游戏里保留"
          : cal.week.some(Boolean)
            ? "点日印，晒出那天最高分的年签"
            : "印上的颜色，取自你当天的最高分",
        175,
        444,
        13,
        bronze,
        false,
        true,
      );
      button(
        19,
        474,
        312,
        !art
          ? "打开丹青谱"
          : saved
            ? "晒今日年签"
            : cal.stamp
              ? "再调一回"
              : "来调今日色",
        () => {
          if (!art) {
            this.close();
            this.hooks?.book();
          } else if (saved) this.showCard(today ?? saved);
          else this.start({ kind: "daily", day: cal.day, id: art.id });
        },
        true,
      );
    });
  }
}
