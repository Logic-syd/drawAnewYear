import { displayOrder, drawPiece, verdict } from "./cloak.ts";
import { effects, type Cue } from "./effects.ts";
import { GuideProgress, Tutorial, guideStep, lesson } from "./guide.ts";
import { paintingFirst, paintingLens } from "./observation.ts";
import { paintingCredit } from "./paintingCredits.ts";
import { Mixing } from "./mixing.ts";
import {
  colors,
  pigments,
  feedback,
  colorHint,
  eligible,
  mean,
  type Store,
} from "./core.ts";
import type { Order } from "./mama.ts";
import type { PlaySession } from "./seasonRound.ts";
import type { TrialActions, TrialEvent } from "./trial/log.ts";
import type { Festival } from "./festival/screen.ts";
import { themes } from "./themes.ts";
import { artwork } from "./art.ts";
import { brush, type Ctx, ink, milk, red } from "./brush.ts";

const strokeHint = "每笔一份，长短都一样";
const rule = "#bc8942",
  soft = "#825c38",
  paper = "#fff8e9";
type Tap = {
  x: number;
  y: number;
  w: number;
  h: number;
  action: (x: number, y: number) => void;
};
export function player(
  c: Ctx,
  layer: Ctx,
  img: CanvasImageSource,
  g: PlaySession,
  load: (
    id: string,
    ready: (image: CanvasImageSource) => void,
    failed: () => void,
  ) => void,
  present = () => {},
  onCue?: (event: Cue) => void,
  notes?: TrialActions,
  festival?: Festival,
  guideStore?: Store,
) {
  const guide =
    guideStore && g.paintingFirst ? new GuideProgress(guideStore) : undefined;
  let exitGuide: (() => void) | undefined;
  let originalPicture: CanvasImageSource | undefined;
  let replaying = false;
  const makeMixer = () => new Mixing(g, () => onCue?.("stroke"));
  let mixing = makeMixer();
  // Only the two seasonal editions use the painting-first flow.
  const firstLook = () => !!g.paintingFirst && !g.done && !g.finished;
  let looking = firstLook();
  let held:
    | {
        mixing: Mixing;
        looking: boolean;
        img: CanvasImageSource;
        attempt: number;
        resumeStats?: () => void;
      }
    | undefined;
  let generation = 0;
  const record = (event: TrialEvent, rating?: number) => {
    if (!g.guiding) notes?.event(event, g.art.id, rating);
  };
  function arrived() {
    if (g.finished) record("summary");
    else if (!g.done) record("view");
  }
  let fadeTimer: ReturnType<typeof setTimeout> | undefined;
  function fadeInk() {
    mixing.sheen = Math.max(0, mixing.sheen - 0.125);
    draw();
    present();
    if (mixing.sheen) fadeTimer = setTimeout(fadeInk, 40);
  }
  let panelX = 0,
    panelY = 0,
    scale = 1;
  const local = (x: number, y: number) => ({
    x: (x - panelX) / scale,
    y: (y - panelY) / scale,
  });
  const cloak = g.inRound;
  let attempt = 0;
  let render = cloak ? () => {} : artwork(layer, img, g.art);
  let book = -1,
    reportPage = 0,
    loading = false,
    failed = false;
  let choosing = !cloak;
  const previews = new Map<string, CanvasImageSource>();
  if (!cloak) previews.set(g.art.id, img);
  function choose(index: number, advance = false) {
    choosing = false;
    if (g.theme === index && !advance) return;
    const id = g.art.id;
    mixing.clear();
    g.startTheme(index, advance);
    if (id !== g.art.id) change();
  }
  function transition(action: () => void) {
    const previous = g.art;
    mixing.clear();
    attempt = 0;
    action();
    looking = firstLook();
    if (previous !== g.art) change();
    else arrived();
  }
  // Keep the entire ordinary session intact, including a half-dyed garment
  // when the lesson is replayed from the album. Never queue a practice card.
  function teach(replay: boolean) {
    if (!guide || g.challenge || exitGuide || loading || failed) return;
    const saved = { g, img, mixing, attempt, looking };
    originalPicture = img;
    replaying = replay;
    exitGuide = () => {
      motion.stop();
      ++generation;
      ({ g, img, mixing, attempt, looking } = saved);
      loading = failed = open = false;
      exitGuide = undefined;
      originalPicture = undefined;
      if (!replay) arrived();
    };
    book = -1;
    attempt = 0;
    g = new Tutorial();
    mixing = makeMixer();
    looking = firstLook();
    change();
  }
  function skipGuide() {
    guide?.finish();
    exitGuide?.();
  }
  function change() {
    const request = ++generation;
    loading = true;
    failed = false;
    load(
      g.art.id,
      (next) => {
        if (generation !== request) return;
        if (cloak) img = next;
        else render = artwork(layer, next, g.art);
        loading = false;
        arrived();
        if (!g.guiding) festival?.ready();
        draw();
        present();
      },
      () => {
        if (generation !== request) return;
        loading = false;
        if (exitGuide) exitGuide();
        else failed = true;
        draw();
        present();
      },
    );
  }
  let width = 0,
    height = 0,
    ratio = 1,
    open = false;
  let inspecting:
    { x: number; y: number; point?: { x: number; y: number } } | undefined;
  const { path, at, box, oval, text } = brush(c);
  // Only repaint the moving section. Finish with one clean frame so the
  // shadows and fine borders match a static view on every pixel density.
  const motion = effects((kind) => {
    if (!kind) {
      draw();
      present();
      return;
    }
    at(panelX, panelY, scale, () => {
      if (kind === "sample") {
        box(-3, 43, 117, 84, 0, paper);
        c.clip();
        paintDish();
      } else if (kind === "select") {
        box(-3, g.guiding ? 188 : 185, 356, g.guiding ? 173 : 176, 0, paper);
        c.clip();
        palette();
      } else if (g.result) {
        box(2, 131, 346, 84, 0, paper);
        c.clip();
        resultMark();
      }
    });
    present();
  }, onCue);
  const taps: Tap[] = [];
  function hit(
    x: number,
    y: number,
    w: number,
    h: number,
    action: Tap["action"],
  ) {
    taps.push({ x, y, w, h, action });
  }
  function placeTaps(x: number, y: number, k: number, first = 0) {
    for (const t of taps.slice(first)) {
      t.x = x + t.x * k;
      t.y = y + t.y * k;
      t.w *= k;
      t.h *= k;
    }
  }
  function blossom(x: number, y: number, size: number, color = red) {
    at(x, y, size, () => {
      for (let i = 0; i < 5; i++)
        at(0, 0, 1, () => oval(0, -4, 3.35, 4, color), i * 1.257);
      oval(0, 0, 1.8, 1.8, "#f9d991");
    });
  }
  function bough() {
    path(
      "M-3 15 Q40 17 74 42 L123 68 L170 78 L218 105 L166 82 L124 73 L152 115 L179 134 L144 114 L115 74 L61 49 L82 99 L55 49 Q36 35 -3 32Z",
      "#542322",
    );
    path(
      "M28 34 L60 28 L112 32 L152 21 M116 68 L164 49 L197 49 M165 80 L191 73 L238 77 M71 72 L53 101 L58 128 M147 112 L152 144 M166 48 L187 25 M84 32 L107 7",
      "",
      ink,
      2,
    );
    [
      [40, 27],
      [60, 51],
      [68, 70],
      [82, 31],
      [104, 10],
      [122, 30],
      [153, 23],
      [55, 101],
      [80, 96],
      [53, 122],
      [162, 49],
      [186, 27],
      [192, 48],
      [125, 68],
      [140, 106],
      [155, 135],
      [176, 129],
      [170, 81],
      [195, 73],
      [215, 75],
      [210, 101],
      [235, 77],
      [36, 54],
    ].forEach(([x, y], i) =>
      blossom(
        x,
        y,
        [1.45, 0.95, 0.6, 1.16][i % 4],
        i % 3 ? "#f3bb75" : "#ffead0",
      ),
    );
  }
  function silk(surface: Ctx) {
    const grad = surface.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, "#9a191e");
    grad.addColorStop(0.5, "#c92e22");
    grad.addColorStop(1, "#861522");
    surface.fillStyle = grad;
    surface.fillRect(0, 0, width, height);
    let seed = 86;
    function rand() {
      return (seed = (seed * 16807) % 2147483647) / 2147483647;
    }
    for (let i = 0; i < 2300; i++) {
      surface.fillStyle =
        i % 13 ? "rgba(96,10,19,.14)" : "rgba(255,215,132,.61)";
      surface.fillRect(
        rand() * width,
        rand() * height,
        rand() * 3,
        rand() * 1.8,
      );
    }
  }
  function backdrop() {
    if (cloak) c.drawImage(layer.canvas, 0, 0, width, height);
    else silk(c);
    const k = Math.min(1.7, width / 1130);
    // Faint ruyi cloud lines in the red silk, away from the mixing surface.
    c.save();
    c.globalAlpha = 0.35;
    for (const [x, y, z] of [
      [width - 164 * k, width >= 760 ? 143 * k : 90 * k, 0.84],
      [0, height * 0.68, 1.3],
      [width - 120 * k, height * 0.6, 0.9],
    ]) {
      at(x, y, k * z, () => {
        path(
          "M-12 20 L49 20 C22 18 26 -6 47 -5 C50 -35 96 -39 103 -12 C121 -20 137 2 117 11 L181 11 M9 27 L105 27 M96 20 L173 20 M51 10 C37 6 46 -3 53 4 C60 -29 94 -29 94 0 C100 -6 117 -3 111 5 M60 13 C46 -6 92 -22 84 1 Q81 11 69 5 Q63 1 74 -1",
          "",
          "#ffdd89",
          2,
        );
      });
    }
    c.restore();
    at(0, 0, festival && width < 760 ? k * 0.64 : k, bough);
    c.save();
    c.translate(width, height);
    c.rotate(Math.PI);
    c.globalAlpha = 0.68;
    at(0, 0, k * 0.52, bough);
    c.restore();
    if (width >= 760) {
      box(16, 16, width - 32, height - 32, 0, "", "#f7cf7e7a");
      for (const x of [16, width - 16])
        for (const y of [16, height - 16]) {
          c.save();
          c.translate(x, y);
          c.scale(x === 16 ? 1 : -1, y === 16 ? 1 : -1);
          path(
            "M0 49 L0 0 L49 0 M8 44 L8 17 L25 17 L25 8 L17 8 L17 25 L8 25 L8 8 L44 8",
            "",
            "#e9bd73",
            1.4,
          );
          c.restore();
        }
    }
  }
  function title(x: number, y: number, k: number) {
    at(x - 139 * k, y, k, () => {
      path(TITLE, "#ffe19b");
      at(
        272,
        25,
        1,
        () => {
          box(-11, -20, 22, 40, 4, "#ffe4aa");
          box(-9, -18, 18, 36, 2, "", red, 0.8);
          text("丹", 0, -8, 14, red, true, true);
          text("青", 0, 8, 14, red, true, true);
        },
        0.055,
      );
    });
  }
  function banner(x: number, y: number, k: number, original: number) {
    if (!festival || g.held || g.guiding) return title(x, y, original * k);
    title(x - 47 * k, y, 0.68 * k);
    festival.badge(c, x + 75 * k, y, k, hit);
  }
  function scroll(x: number, y: number, w: number, h: number) {
    if (cloak) {
      const work = g.art as Order;
      const quote = g.done
        ? g.guiding && !g.collected && eligible(g.result!.rating)
          ? "调到 99% 就能收藏，收下这抹红吧！"
          : (festival?.outcome() ?? "妈妈验收 · " + g.part.name)
        : "“" + (g.guiding ? guideStep(g).quote : work.question) + "”";
      displayOrder(c, img, work, x, y, w, h, g.result?.color ?? g.mixed, quote);
      hit(x, y, w * 0.41, h, () => (open = true));
      return;
    }
    c.save();
    c.shadowColor = "#49240855";
    c.shadowBlur = 15;
    c.shadowOffsetY = 6;
    box(x, y, w, h, 1, "#deb671");
    c.restore();
    const a = x + 8,
      b = y + 5,
      d = w - 16,
      e = h - 10;
    box(a - 3, b - 2, d + 6, e + 4, 0, "", "#774321");
    const { w: iw, h: ih } = g.art;
    const mirror = g.art.id === "mirror";
    const crop = mirror
      ? Math.max(805, Math.min(1121, (600 * e) / d))
      : g.art.id === "yeyan" && g.current >= 4
        ? 119
        : Math.min(ih, iw * 1.55);
    const sw = mirror ? 600 : Math.min(iw, (crop * d) / e);
    const sx = Math.max(0, Math.min(iw - sw, g.part.x - sw / 2));
    const sy = Math.max(
      0,
      Math.min(ih - crop, (mirror ? 648 : g.part.y) - crop / 2),
    );
    const side = (d - (e * sw) / crop) / 2;
    if (side > 1) {
      // Silk borders keep the feet and the hairpin inside the same mobile frame.
      c.save();
      box(a, b, d, e, 0, "#184950");
      c.clip();
      c.globalAlpha = 0.32;
      for (const x of [a, a + d - side]) {
        for (let i = 0; i < side + 12; i += 14)
          for (let y = 0; y < e + 10; y += 14) {
            at(x + i, b + y, 1, () => {
              path(
                "M-7 0 L0 -7 L7 0 L0 7Z M-4 0 L0 -4 L4 0 L0 4Z",
                "",
                "#f1cd83",
                0.8,
              );
              oval(0, 0, 1.3, 1.3, "#eec577");
            });
          }
      }
      c.restore();
      for (const x of [a + side - 3, a + d - side])
        box(x, b, 3, e, 0, "#e5bd70");
    }
    c.drawImage(layer.canvas, sx, sy, sw, crop, a + side, b, d - 2 * side, e);
    for (const top of [y - 4, y + h - 5]) {
      const wood = c.createLinearGradient(0, top, 0, top + 10);
      wood.addColorStop(0, "#381117");
      wood.addColorStop(0.4, "#92342b");
      wood.addColorStop(1, "#371315");
      c.fillStyle = wood;
      c.fillRect(x - 9, top, w + 18, 10);
      for (const left of [x - 12, x + w + 3]) {
        box(left, top - 1, 9, 12, 2, "#261d1b");
        box(left + 3, top, 3, 10, 0, "#f6c55d");
      }
    }
    box(x + 14, y + 14, 63, 29, 14, "rgba(49,27,13,.75)", "#efcd89");
    text("主题", x + 45, y + 28, 15, milk, true, true);
    hit(x + 8, y + 8, 75, 41, () => (choosing = true));
    // The rest of the scroll opens the inspection view.
    box(x + w - 47, y + 14, 29, 29, 14, "rgba(49,27,13,.64)");
    at(x + w - 33, y + 28, 1, () =>
      path(
        "M-7 -2 L-7 -7 L-2 -7 M2 -7 L7 -7 L7 -2 M7 2 L7 7 L2 7 M-2 7 L-7 7 L-7 2",
        "",
        milk,
        1.5,
      ),
    );
    if (g.done) {
      at(
        x + 36,
        y + h - 48,
        1,
        () => {
          box(-20, -20, 40, 40, 3, red, milk);
          text("新岁", 0, -9, 16, milk, true, true);
          text("如意", 0, 9, 16, milk, true, true);
        },
        -0.08,
      );
    }
    hit(x, y, w, h, () => (open = true));
  }
  function dish(i: number, x: number, y: number, suggested?: number) {
    const color = colors[i];
    c.save();
    c.shadowColor = "#5d310e45";
    c.shadowBlur = 5;
    c.shadowOffsetY = 3;
    oval(x, y, 27, 26, "#f4fcf8", "#57797a", 0.8);
    c.restore();
    oval(x, y, 24, 23, "", "#266271", 0.9);
    oval(x, y, 21.5, 20.5, "#b9d1c9");
    const glaze = c.createRadialGradient(x + 5, y + 5, 4, x, y, 23);
    glaze.addColorStop(0, color);
    glaze.addColorStop(0.73, color);
    glaze.addColorStop(1, i === 6 ? "#d4c9ad" : "#3b1a1133");
    c.fillStyle = glaze;
    c.beginPath();
    c.arc(x, y, 21, 0, Math.PI * 2);
    c.fill();
    at(x, y, 1, () =>
      path(
        "M-16 -5 Q-12 -17 1 -16 Q-10 -13 -16 -5 M8 16 Q15 11 17 4 Q17 13 8 16",
        "rgba(255,255,255,.55)",
      ),
    );
    const chosen = mixing.selected === i;
    if (!chosen && suggested === i) {
      oval(x, y, 31, 30, "", "#ebac34", 3);
      at(x + 23, y - 21, 1, () => {
        oval(0, 0, 10, 10, red, paper, 1.5);
        path("M4 -4 L-4 4 M-4 -3 L-4 4 L3 4", "", "#fff", 2);
      });
    }
    if (chosen) {
      if (cloak) motion.selection(c, x, y);
      else oval(x, y, 31, 30, "", red, 1.9);
    }
    const used = g.strokesByPigment[i];
    if (cloak && used > 0) {
      // The count stays on the left when the selection check moves elsewhere.
      const label = String(used);
      const w = 20 + 6 * (label.length - 1);
      box(x - 21 - w / 2, y - 31, w, 20, 10, "#184943", paper, 1.6);
      text(label, x - 21, y - 20.5, 13, "#fff4d6", true);
    }
    text(pigments[i], x, y + 40, 15, chosen && cloak ? red : ink, true, true);
  }
  function nextPigment() {
    const i = mixing.selected;
    if (g.guiding) {
      const step = guideStep(g);
      const ready = step.pigment === -1;
      const label = ready || i === step.pigment ? step.action : step.pick;
      box(14, 165, 322, 22, 11, "#f8e6bf");
      text(label, 175, 176, 15, red, true, true);
      if (!ready && i === step.pigment) {
        oval(241, 101, 107, 62, "", "#d29a33", 2.4);
        // Cover the shared empty dish's swipe arrows only during the lesson.
        if (!g.mixed) {
          oval(241, 101, 92, 48, "#fffdf5");
          at(241, 89, 1, () =>
            path(
              "M-6 12 L-13 3 Q-14 0 -11 0 L-5 4 L-5 -11 C-5 -15 0 -15 0 -11 L0 -3 Q3 -6 5 -2 Q9 -4 10 0 Q15 -1 14 5 L12 12 Q11 15 8 15 L-1 15 Q-4 15 -6 12Z",
              "#eff5ec",
              ink,
              1.8,
            ),
          );
          text(strokeHint, 241, 119, 15, ink, true, true);
        }
      }
      return;
    }
    if (g.resumeMix) {
      const previous = g.previousVerdict;
      const next = g.mixed && !mixing.active && g.previewTap?.(i);
      if (next) {
        text("试添" + pigments[i], 42, 173, 13, soft, true, true);
        path("M76 173 L91 173 M86 168 L91 173 L86 178", "", soft, 1.5);
        box(100, 164, 46, 18, 5, next, "#966e4080");
      } else if (previous) {
        const hint = eligible(previous.rating)
          ? "已达标"
          : colorHint(g.part.color, previous.color);
        const label = "上次 " + previous.rating.toFixed(1) + "% · " + hint;
        text(label, 83, 173, 13, soft, true);
      } else if (i >= 0) {
        text("下一笔", 45, 173, 13, soft, false, true);
        oval(76, 173, 6, 6, colors[i], "#966e4080", 1);
        text(pigments[i], 102, 173, 14, ink, true, true);
      }
      if (previous || i >= 0) text(strokeHint, 242, 173, 13, ink, true, true);
      return;
    }
    if (i < 0 || !cloak) return;
    // Keep this outside the mixing dish even after its first stroke.
    at(175, 174, 1, () => {
      path("M-89 0 L-53 0 M53 0 L89 0", "", "#d6b581", 1);
      text("下一笔", -24, 0, 13, soft, false, true);
      oval(5, 0, 6, 6, colors[i], "#966e4080", 1);
      text(pigments[i], 30, 0, 14, ink, true, true);
    });
  }
  function palette(interactive = false) {
    const suggested = g.guiding ? guideStep(g).pigment : undefined;
    for (let i = 0; i < 8; i++) {
      const x = 43.75 + (i % 4) * 87.5;
      const y = (cloak ? 222 : 217) + Math.floor(i / 4) * (cloak ? 83 : 87);
      const available = suggested === undefined || suggested === i;
      c.save();
      if (!available) c.globalAlpha = 0.46;
      dish(i, x, y, suggested);
      c.restore();
      if (interactive && available)
        hit(x - 41, y - 33, 82, cloak ? 83 : 86, () => {
          if (mixing.selected === i) return;
          mixing.selected = i;
          if (cloak) motion.play({ kind: "select" });
        });
    }
  }
  function button(
    x: number,
    w: number,
    label: string,
    action: () => void,
    {
      main = false,
      y = 367,
      enabled = true,
      icon,
    }: {
      main?: boolean;
      y?: number;
      enabled?: boolean;
      icon?: "reset" | "next";
    } = {},
  ) {
    const col = main ? "#fff9ed" : enabled ? ink : "#978e79";
    const cx = x + w / 2,
      cy = y + 23;
    box(
      x,
      y,
      w,
      46,
      8,
      main ? (enabled ? red : "#c86a5a") : enabled ? "#edf5ef" : "#f2ecde",
      main ? "" : enabled ? "#37665f" : "#d5c9b0",
    );
    if (main) box(x + 4, y + 4, w - 8, 38, 5, "", "#ffe5a0ae");
    if (icon === "reset") {
      at(cx - 19, cy, 1, () =>
        path(
          "M-7 -7 L-7 -1 L-1 -1 M-7 -1 C-5 -10 8 -9 8 0 C8 8 -3 10 -6 4",
          "",
          col,
          1.8,
        ),
      );
    } else if (icon === "next") {
      at(cx + 27, cy, 1, () => path("M-2 -5 L3 0 L-2 5", "", col, 1.8));
    }
    const offset = icon === "reset" ? 10 : icon === "next" ? -6 : 0;
    text(
      label,
      cx + offset,
      cy,
      main ? (g.done || g.finished ? 17 : 19) : 16,
      col,
      true,
      true,
    );
    if (enabled) hit(x, y, w, 46, action);
  }
  function advance() {
    record("advance", g.best[g.art.id]?.rating);
    transition(() => g.advance());
  }
  function nextButton(x: number, w: number, main: boolean) {
    if (g.held) return button(x, w, "回原题", leave, { main });
    const summaryNext = g.lastQuestion;
    button(x, w, summaryNext ? "看成绩单" : "下一题", advance, {
      main,
      enabled: g.canAdvance,
      icon: main || summaryNext ? undefined : "next",
    });
  }
  function submit() {
    if (!g.canSubmit) return;
    g.confirm();
    if (g.result) {
      record("submit", g.result.rating);
      if (g.guiding) guide?.finish();
      else festival?.submit(g.result);
    }
    if (!g.canResume) mixing.clear();
    if (cloak && g.result)
      motion.play({ kind: "score", perfect: eligible(g.result.rating) });
  }
  function continuePainting() {
    if (!g.resumeMix?.()) return;
    attempt++;
    record("resume");
    // Keep the actual marks when returning directly from scoring. A saved
    // scorecard retains counts, not touch paths. Show an even wash there.
    if (!mixing.lines.length)
      mixing.lines.push([
        { x: 196, y: 100 },
        { x: 240, y: 83 },
        { x: 291, y: 101 },
        { x: 242, y: 118 },
        { x: 191, y: 105 },
      ]);
  }
  function resultMark() {
    const { rating } = g.result!;
    const label = cloak
      ? verdict(rating, attempt, g.art as Order, g.index).label
      : "原色契合度";
    text(label, 175, 150, 14, soft, true);
    if (cloak) motion.score(c, rating, eligible(rating));
    else text(rating.toFixed(1) + "%", 175, 189, 42, red, true, true);
  }
  function paintDish() {
    mixing.paint(c);
    // Keep the Studio reference intact. Overlap the right side of the
    // dry brush with the scored colour, clear of the dish's wet tip.
    const mixed = g.resumeMix && g.mixed;
    if (mixed) {
      at(
        54,
        85,
        1,
        () => {
          path(
            "M0 -29 L32 -28 L47 -29 L38 -25 L51 -25 L48 -18 L51 -14 L49 -3 L52 1 L48 6 L50 14 L46 15 L47 21 L35 21 L44 23 L22 24 L28 26 L0 26 Z",
            mixed,
          );
          oval(53, -15, 2, 1.7, mixed);
        },
        -0.085,
      );
      box(4, 126, 100, 26, 0, paper);
      text("原色", 28, 139, 14, "#1e4946", true, true);
      text("我的", 81, 139, 14, "#1e4946", true, true);
    }
    // A short brush reveal only on the reference. The shared mixer, which
    // is also used to verify solutions in Studio, stays untouched.
    const right = 110 * motion.sampleWidth;
    if (right < 110) box(right, 44, 110 - right, 82, 0, paper);
  }
  function panel() {
    // Neutral silk beneath both colors keeps the reference clear of the red frame.
    c.save();
    c.shadowColor = "#4c091960";
    c.shadowBlur = 10;
    c.shadowOffsetY = 3;
    box(-12, -10, 374, 435, 10, paper, "#e7bf74", 1.3);
    c.restore();
    box(-8, -6, 366, 427, 7, "", "#cca366", 0.8);
    for (const x of [-8, 358])
      for (const y of [-6, 421]) {
        c.save();
        c.translate(x, y);
        c.scale(x < 0 ? 1 : -1, y < 0 ? 1 : -1);
        path("M0 12 L5 12 L5 5 L12 5 L12 0 M0 5 L5 5 L5 0", "", rule, 0.9);
        c.restore();
      }
    const scene = g.art;
    const heading = g.challenge
      ? g.challenge.kind === "friend"
        ? "好友比色"
        : "今日一色"
      : cloak
        ? "妈妈的新衣"
        : scene.title;
    blossom(9, 14, 0.95);
    const size = Math.min(19, 163 / heading.length);
    text(heading, 22 + (heading.length * size) / 2, 14, size, ink, true, true);
    if (cloak)
      text(
        (g.guiding ? "初试" : festival?.caption) ||
          (g.practicing
            ? `已藏 ${g.savedCount}`
            : `${g.index + 1} / ${g.works.length}`),
        g.challenge ? 145 : 155,
        14,
        13,
        soft,
        true,
      );
    text(g.part.name, 228, 14, 15, red, true, true);
    if (g.guiding) {
      text("调色教学", 313, 14, 14, soft, true, true);
    } else {
      box(278, 0, 71, 29, 14, "#efe7ce", rule);
      text("丹青谱", 313, 14, 14, ink, true, true);
      hit(273, -3, 79, 36, () => (book = 0));
    }
    box(0, 31, 350, 1, 0, "#ba935961");
    if (g.result) {
      const { color, rating } = g.result;
      const reply = cloak
        ? verdict(rating, attempt, scene as Order, g.index)
        : undefined;
      const line = reply?.line ?? feedback(rating, g.part.color, color);
      const credit = cloak ? paintingCredit(scene.id) : undefined;
      const title = credit ? "《" + scene.title + "》" : scene.credit;
      text(
        title,
        175,
        credit ? 47 : 53,
        Math.min(15, 332 / title.length),
        soft,
        true,
        true,
      );
      if (credit) text(credit.full, 175, 68, 13, soft, false, true, 332);
      const lines = scene.note.split("\n");
      lines.forEach((s, i) =>
        text(
          s,
          175,
          (credit ? 90 : 79) + i * 22,
          Math.min(14, 330 / s.length),
          ink,
          false,
          true,
        ),
      );
      box(14, 129, 322, 1, 0, "#ba935961");
      resultMark();
      text(line, 175, 227, Math.min(16, 334 / line.length), ink, true, true);
      text("画中原色", 89, 257, 14, soft);
      text(
        cloak && rating < (g.resumeMix ? 99 : 98)
          ? "我的颜色 · " + colorHint(g.part.color, color)
          : "我的颜色",
        261,
        257,
        14,
        soft,
      );
      if (g.resumeMix) {
        c.save();
        box(9, 272, 332, 34, 8, g.part.color, "#684d2633");
        c.clip();
        c.fillStyle = color;
        c.fillRect(175, 272, 166, 34);
        c.restore();
      } else {
        box(23, 272, 132, 34, 8, g.part.color, "#684d2633");
        box(195, 272, 132, 34, 8, color, "#684d2633");
      }
      if (eligible(rating)) {
        const inAlbum = g.collected || (!!festival && g.hasSaved(scene.id));
        box(91, 316, 168, 37, 18, inAlbum ? "#e4ece4" : "#20594f");
        text(
          g.collected
            ? g.local
              ? "已收入丹青谱"
              : "已收藏 · 仅本次有效"
            : inAlbum
              ? "本题已入丹青谱"
              : "收入丹青谱",
          175,
          334,
          15,
          inAlbum ? ink : milk,
          true,
          true,
        );
        hit(91, 314, 168, 42, () => {
          if (inAlbum) return;
          g.collect();
          if (g.guiding && guide && g.collected)
            g.local = guide.finish(g.result);
          if (g.collected) record("collect");
        });
      } else text("契合度达到 99%，就能收入丹青谱", 175, 334, 14, soft);
      if (g.guiding) {
        button(0, 132, "再学一次", () => {
          g.retry();
          mixing.clear();
          looking = firstLook();
        });
        button(140, 210, replaying ? "回到游戏" : "开始第一题", skipGuide, {
          main: g.collected,
        });
        return;
      }
      if (cloak) {
        const left = festival ? 105 : 146;
        if (g.hasSaved(scene.id)) button(0, left, "丹青谱", () => (book = 0));
        else if (g.canResume)
          button(0, left, "接着调", continuePainting, {
            main: !eligible(rating),
          });
        else
          button(0, left, "再试一次", () => {
            attempt++;
            g.retry();
          });
        if (festival)
          button(113, 111, "晒给朋友", () =>
            festival.showCard(g.result!, img, line),
          );
        nextButton(
          festival ? 232 : 158,
          festival ? 118 : 192,
          !g.canResume || eligible(rating),
        );
        return;
      }
      button(0, 108, "再试一次", () => g.retry());
      button(118, 110, "换主题", () => (choosing = true));
      button(238, 112, "下一题", () => choose(g.theme, true), { main: true });
      return;
    }
    hit(131, 36, 219, 131, () => {});
    paintDish();
    nextPigment();
    palette(true);
    if (cloak) {
      button(
        0,
        84,
        "重调",
        () => {
          record("reset");
          mixing.clear();
        },
        {
          enabled: g.canSubmit,
          icon: "reset",
        },
      );
      button(94, 162, "给妈妈瞧瞧", submit, {
        main: true,
        enabled: g.canSubmit && (!g.guiding || guideStep(g).pigment === -1),
      });
      if (g.guiding) button(266, 84, "跳过教学", skipGuide);
      else nextButton(266, 84, false);
      return;
    }
    for (const x of [6, 344]) {
      at(
        x,
        390,
        1,
        () => path("M0 0 L40 0 M33 0 L39 -4 L45 0 L39 4 Z", rule, rule, 1),
        x === 6 ? 0 : Math.PI,
      );
    }
    button(68, 214, "落款", submit, { main: true, enabled: g.canSubmit });
  }
  function summary() {
    const k = Math.min((width - 28) / 350, (height - 28) / 668, 1.36);
    const x = (width - 350 * k) / 2,
      y = (height - 668 * k) / 2;
    const scores = g.works.map((a) => g.best[a.id].rating);
    const perfect = scores.filter(eligible).length;
    banner(width / 2, y, k, 0.83);
    const first = taps.length;
    at(x, y, k, () => {
      box(0, 58, 350, 610, 12, paper, "#e8c27d", 2);
      box(6, 64, 338, 598, 8, "", rule, 0.9);
      blossom(47, 97, 1.1);
      blossom(303, 97, 1.1);
      text(
        g.allSaved ? "新衣齐了，过年啦！" : "妈妈的新衣",
        178,
        97,
        23,
        red,
        true,
        true,
      );
      text(
        "平均契合度 " +
          mean(scores).toFixed(1) +
          "%　·　" +
          perfect +
          " 件完全契合",
        175,
        130,
        14,
        ink,
        true,
      );
      const pages = Math.ceil(g.works.length / 10);
      const offset = reportPage * 10;
      const compact = pages > 1;
      g.works.slice(offset, offset + 10).forEach((art, i) => {
        const left = 16 + (i % 2) * 163,
          top = compact
            ? 148 + Math.floor(i / 2) * 72
            : 153 + Math.floor(i / 2) * 82;
        const best = g.best[art.id];
        const tile = compact ? 61 : 69;
        const height = tile + 6;
        const cx = left + height / 2;
        box(left, top, 155, height, 7, "#f7ecd5", "#d6b179", 0.9);
        box(left + 3, top + 3, tile, tile, 5, "#164645");
        oval(
          cx,
          top + height / 2,
          tile * 0.435,
          tile * 0.435,
          "#245755",
          "#bd9d59",
          0.65,
        );
        at(cx, top + 4, tile / 230, () =>
          drawPiece(c, (art as Order).piece ?? art.id, best.color),
        );
        if (g.hasSaved(art.id)) {
          box(left + 4, top + 4, 17, 18, 3, red, "#ffd695", 0.75);
          text("藏", left + 12.5, top + 13, 12, milk, true, true);
        }
        text(
          art.parts[best.part].name,
          left + (compact ? 110 : 113),
          top + (compact ? 21 : 24),
          15,
          ink,
          true,
          true,
        );
        text(
          best.rating.toFixed(1) + "%",
          left + (compact ? 110 : 113),
          top + (compact ? 47 : 51),
          16,
          eligible(best.rating) ? red : soft,
          true,
        );
        hit(left, top, 155, height, () =>
          transition(() => g.revisit(offset + i)),
        );
      });
      if (compact) {
        const turn = (x: number, label: string, step: number) => {
          const enabled = reportPage + step >= 0 && reportPage + step < pages;
          box(
            x,
            516,
            92,
            34,
            17,
            enabled ? "#f5ead1" : "#f5efdf",
            enabled ? rule : "#e4d7bd",
          );
          text(label, x + 46, 533, 15, enabled ? red : "#998c78", true, true);
          if (enabled) hit(x - 5, 511, 102, 44, () => (reportPage += step));
        };
        turn(18, "上一页", -1);
        text(`${reportPage + 1} / ${pages}`, 175, 533, 15, ink, true);
        turn(240, "下一页", 1);
      }
      if (g.allSaved) {
        text("新衣都收入丹青谱啦，点开看看你的得意之作", 175, 577, 13, soft);
        button(80, 190, "丹青谱", () => (book = 0), { main: true, y: 600 });
        return;
      }
      text(
        `已藏 ${g.savedCount} 件，点开可补收藏，没藏的还能再画`,
        175,
        577,
        13,
        soft,
      );
      button(16, 142, "丹青谱", () => (book = 0), { y: 600 });
      button(
        169,
        165,
        "继续染衣",
        () =>
          transition(() => {
            reportPage = 0;
            g.restart();
          }),
        {
          main: true,
          y: 600,
        },
      );
    });
    placeTaps(x, y, k, first);
  }
  function bookshelf() {
    const showGuide = guide && !g.challenge;
    if (showGuide && !guide.card) guide.refresh();
    const h = showGuide ? 554 : 500;
    const k = Math.min((width - 30) / 350, (height - 60) / h, 1.35);
    const x = (width - 350 * k) / 2,
      y = (height - h * k) / 2;
    at(x, y, k, () => {
      box(0, 0, 350, h, 12, paper, rule, 2);
      box(6, 6, 338, h - 12, 8, "", rule);
      text("华夏丹青谱", 175, 36, 23, red, true, true);
      text("返回", 303, 36, 16, ink, true, true);
      if (notes) {
        box(14, 18, 84, 36, 16, "#f6edd9", rule);
        text("试玩小记", 56, 36, 15, ink, true, true);
        hit(9, 10, 95, 52, notes.open);
      } else {
        box(19, 19, 36, 35, 4, red);
        text("典藏", 37, 36, 14, milk, true, true);
      }
      const archive = g.archive ?? [];
      const entries = [
        ...g.saved.map((r) => {
          const a = g.works.find((a) => a.id === r.id)!;
          return {
            ...r,
            title: a.title,
            name: a.parts[r.part].name,
            old: false,
          };
        }),
        ...archive.map((r) => ({ ...r, old: true })),
      ];
      const canShare =
        festival && entries.slice(book * 5, book * 5 + 5).some((r) => !r.old);
      if (entries.length)
        text(
          archive.length
            ? `本辑 ${g.savedCount} / ${g.works.length} 件　·　旧藏 ${archive.length} 件`
            : "已点亮 " + g.savedCount + " 幅",
          canShare ? 127 : 175,
          61,
          12,
          soft,
          true,
        );
      if (canShare)
        text(
          archive.length ? "点本辑晒年签" : "点衣物晒年签",
          archive.length ? 275 : 236,
          61,
          12,
          red,
          true,
        );
      hit(273, 12, 65, 46, () => (book = -1));
      if (!entries.length && showGuide && guide.card) {
        const { color } = guide.card;
        box(31, 83, 288, 278, 10, "#143d39", "#b99058");
        box(36, 88, 278, 268, 7, "", "#dab77a", 0.9);
        text("初 试 丹 青", 175, 116, 17, "#f8d695", true, true);
        at(175, 133, 0.96, () => drawPiece(c, lesson.piece!, color));
        text("你的第一件朱红外衫", 175, 392, 20, ink, true, true);
        text(
          guide.card.counts[4] ? "朱砂 · 蛤粉 · 胭脂" : "朱砂 · 蛤粉",
          175,
          424,
          15,
          soft,
          true,
          true,
        );
      } else if (!entries.length) {
        text("等你来收下第一抹中国色", 175, 204, 19, ink, true, true);
        text("契合度达到 99% 后，点「收入丹青谱」", 175, 241, 15, soft);
      }
      entries.slice(book * 5, book * 5 + 5).forEach((r, i) => {
        const y = 88 + i * 79;
        if (festival && !r.old)
          hit(18, y - 14, 315, 66, () => festival.showCard(r));
        box(20, y - 12, 44, 44, 8, r.color, rule);
        if (r.old) {
          box(21, y + 18, 42, 16, 4, "#5c3229");
          text("旧藏", 42, y + 26, 11, milk, true);
        }
        const name = r.title + " · " + r.name;
        text(name, 173, y, Math.min(15, 197 / name.length), ink, true, true);
        text(r.rating.toFixed(1) + "%", 300, y, 14, red, true);
        const verse = cloak
          ? "用色　" +
            pigments.filter((_, idx) => r.counts[idx] > 0).join(" · ")
          : g.works.find((a) => a.id === r.id)!.note.split("\n")[1];
        text(verse, 200, y + 25, Math.min(13, 248 / verse.length), soft);
        box(22, y + 48, 306, 1, 0, "#ba935961");
      });
      if (entries.length)
        text(
          book + 1 + " / " + Math.max(1, Math.ceil(entries.length / 5)),
          175,
          466,
          14,
          soft,
        );
      if (book) {
        text("上一页", 69, 466, 15, red, true);
        hit(15, 444, 105, 44, () => book--);
      }
      if ((book + 1) * 5 < entries.length) {
        text("下一页", 281, 466, 15, red, true);
        hit(230, 444, 105, 44, () => book++);
      }
      if (showGuide) {
        const card = guide.card;
        box(17, 492, 316, 43, 9, "#f5e6ca");
        if (card) box(26, 501, 24, 24, 5, card.color, rule);
        text(
          card
            ? "汉宫春晓 · " + card.rating.toFixed(1) + "%"
            : "《汉宫春晓图》",
          131,
          514,
          15,
          ink,
          true,
          true,
        );
        text("调色教学  ›", 273, 514, 15, red, true, true);
        hit(17, 489, 316, 49, () => teach(true));
      }
    });
    placeTaps(x, y, k);
  }
  function picker() {
    const k = Math.min((width - 28) / 350, (height - 24) / 572, 1.36);
    const x = (width - 350 * k) / 2,
      y = (height - 572 * k) / 2;
    title(width / 2, y + 5 * k, k);
    at(x, y, k, () => {
      text("过年啦，先忙哪件事？", 175, 87, 17, milk, true, true);
      themes.forEach((theme, i) => {
        const top = 117 + i * 144;
        box(0, top, 350, 131, 10, paper, "#e3b46e", 2);
        box(5, top + 5, 340, 121, 7, "", rule, 0.8);
        const picture = previews.get(theme.image);
        box(12, top + 12, 107, 107, 1, "#e1c49b", rule);
        if (picture) {
          const [sx, sy, sw, sh] = theme.crop;
          c.drawImage(picture, sx, sy, sw, sh, 13, top + 13, 105, 105);
        }
        text(
          theme.name,
          230,
          top + 40,
          Math.min(23, 198 / theme.name.length),
          red,
          true,
          true,
        );
        text(theme.line, 230, top + 72, 15, ink, false, true);
        path("M169 " + (top + 100) + " l40 0 m42 0 l40 0", "", rule, 1);
        blossom(230, top + 100, 0.94);
        hit(0, top, 350, 131, () => choose(i));
      });
      if (g.theme >= 0) {
        text("返回", 175, 557, 16, milk, true, true);
        hit(108, 534, 134, 40, () => (choosing = false));
      }
    });
    placeTaps(x, y, k);
  }
  function spill() {
    taps.length = 0;
    const k = Math.min((width - 30) / 320, (height - 30) / 200, 1.3);
    const x = (width - 320 * k) / 2,
      y = (height - 200 * k) / 2;
    c.fillStyle = "rgba(34,15,12,0.58)";
    c.fillRect(0, 0, width, height);
    at(x, y, k, () => {
      box(0, 0, 320, 200, 14, paper, rule, 2);
      box(6, 6, 308, 188, 10, "", rule);
      blossom(160, 33, 1.15);
      text("颜料溢出了", 160, 71, 26, red, true, true);
      text("换一碟新颜料，再调一次吧。", 160, 107, 15, ink, false, true);
      box(69, 132, 182, 46, 8, red);
      box(73, 136, 174, 38, 5, "", "#f1bd76");
      text("重来", 160, 155, 19, milk, true, true);
    });
    hit(x + 69 * k, y + 132 * k, 182 * k, 46 * k, () => mixing.clear());
  }
  function draw() {
    if (!open || festival?.isOpen) inspecting = undefined;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.lineJoin = "round";
    c.lineCap = "round";
    taps.length = 0;
    backdrop();
    if (festival?.isOpen) return festival.draw(c, width, height, hit);
    if (loading || failed) {
      text(
        failed ? "图像未载入 · 点按重试" : "正在展卷…",
        width / 2,
        height / 2,
        18,
        milk,
      );
      if (g.challenge) {
        text(
          g.held ? "回原题" : "回常规",
          width / 2,
          height / 2 + 57,
          17,
          "#ffe19b",
          true,
          true,
        );
        hit(width / 2 - 80, height / 2 + 33, 160, 50, leave);
      }
      if (failed) hit(0, 0, width, height, change);
      return;
    }
    if (choosing) {
      picker();
      return;
    }
    if (book >= 0) return bookshelf();
    if (g.finished) return summary();
    if (looking && !g.done) {
      const caption =
        (g.guiding ? "初试丹青" : festival?.caption) ||
        (g.practicing
          ? "已藏 " + g.savedCount
          : g.index + 1 + " / " + g.works.length);
      return paintingFirst(
        c,
        img,
        g.art as Order,
        width,
        height,
        !!g.guiding,
        caption,
        hit,
        {
          banner,
          album: g.guiding ? skipGuide : () => (book = 0),
          mix: () => {
            looking = false;
            motion.play({ kind: "sample" });
          },
          back: g.held ? leave : undefined,
          next: !g.guiding && g.canAdvance ? advance : undefined,
        },
      );
    }
    render(open ? null : g.fills);
    if (open) {
      const { w, h } = g.art;
      const credit = cloak ? paintingCredit(g.art.id) : undefined;
      const lines: string[] = [];
      const available = width - 30;
      if (credit) {
        c.font = '14px "Noto Serif CJK SC",serif';
        if (credit.collection && c.measureText(credit.full).width > available)
          lines.push(credit.byline, credit.collection);
        else lines.push(credit.full);
      }
      const pictureHeight = height - 54 - 22 * lines.length;
      const s = Math.min(available / w, (pictureHeight - 30) / h);
      c.drawImage(
        cloak ? img : layer.canvas,
        (width - w * s) / 2,
        (pictureHeight - h * s) / 2,
        w * s,
        h * s,
      );
      const imageLabel = "《" + g.art.title + "》原图　点按返回";
      const titleY = pictureHeight + 20;
      text(
        imageLabel,
        width / 2,
        titleY,
        Math.min(15, (width - 22) / imageLabel.length),
        milk,
        true,
        true,
      );
      lines.forEach((line, i) =>
        text(
          line,
          width / 2,
          titleY + 22 * (i + 1),
          14,
          "#ffe19b",
          false,
          true,
          available,
        ),
      );
      if (credit && s < 0.9 && pictureHeight >= 200) {
        text(
          "滑动画面，放大细看",
          width / 2,
          height - 13,
          12,
          milk,
          false,
          true,
        );
        hit(
          (width - w * s) / 2,
          (pictureHeight - h * s) / 2,
          w * s,
          h * s,
          (x, y) => {
            inspecting = { x, y };
          },
        );
        if (inspecting?.point)
          paintingLens(
            c,
            img,
            g.art,
            width,
            pictureHeight,
            s,
            inspecting.point,
          );
      }
      hit(0, 0, width, height, () => (open = false));
      return;
    }
    const wide = width >= 760 || width > height * 1.22;
    const k = wide
      ? Math.min((width - 64) / 800, (height - 44) / 540, 1.45)
      : Math.min((width - 36) / 350, (height - 12) / 790, 1.17);
    let x: number, y: number;
    if (wide) {
      x = width / 2 + 32 * k;
      y = height / 2 - 165 * k;
      scroll(width / 2 - 380 * k, height / 2 - 261 * k, 354 * k, 522 * k);
      banner(x + 175 * k, y - 89 * k, k, 1.08);
    } else {
      const h = Math.min(height - 519 * k, 420 * k);
      x = width / 2 - 175 * k;
      y = (height - h - 519 * k) / 2 + h + 84 * k;
      banner(width / 2, y - h - 77 * k, k, 0.74);
      scroll(x, y - h - 20 * k, 350 * k, h);
    }
    panelX = x;
    panelY = y;
    scale = k;
    const first = taps.length;
    at(x, y, k, panel);
    if (g.overflow && !mixing.active) return spill();
    at(x, y, k, () => mixing.drawTip(c));
    placeTaps(x, y, k, first);
  }
  // Keep the original mixer itself so the brush selection, exact paths and
  // pending near-miss all survive one detour without entering saved game data.
  function leave() {
    const hadDish = g.held;
    if (!g.leaveChallenge?.()) return;
    motion.stop();
    open = false;
    book = -1;
    if (!hadDish) return;
    ++generation;
    if (held) {
      ({ mixing, img, attempt, looking } = held);
      held.resumeStats?.();
      held = undefined;
      loading = failed = false;
    } else {
      // The first picture of a cold launch may itself be the invitation.
      mixing = makeMixer();
      attempt = 0;
      looking = firstLook();
      change();
    }
  }
  festival?.bind(
    {
      enter(req) {
        motion.stop();
        exitGuide?.();
        open = false;
        book = -1;
        if (g.challenge) leave();
        if (!g.enterChallenge?.(req)) return false;
        if (g.held) {
          if (!loading && !failed)
            held = {
              mixing,
              img,
              attempt,
              looking,
              resumeStats: notes?.suspend?.(),
            };
          mixing = makeMixer();
          looking = firstLook();
          attempt = 0;
          change();
        } else if (!loading && !failed) {
          if (g.done) {
            g.retry();
            mixing.clear();
            looking = firstLook();
            record("view");
          }
          festival.ready();
        }
        return true;
      },
      leave,
      // WeChat can share via the system menu even while the lesson is open.
      picture: () => originalPicture ?? (loading || failed ? undefined : img),
      book() {
        exitGuide?.();
        book = 0;
      },
      photo(id, show) {
        if (id === g.art.id && !loading && !failed) show(img);
        else load(id, show, () => show());
      },
      paint() {
        if (width) {
          motion.stop();
          draw();
          present();
        }
      },
    },
    notes,
  );
  if (
    guide?.first &&
    !g.challenge &&
    !festival?.isOpen &&
    !Object.keys(g.best).length
  )
    teach(false);
  else arrived();
  for (const id of new Set(cloak ? [] : themes.map((t) => t.image))) {
    if (!previews.has(id))
      load(
        id,
        (image) => {
          previews.set(id, image);
          if (choosing && width) {
            draw();
            present();
          }
        },
        () => {},
      );
  }
  return {
    resize(w: number, h: number, dpr: number) {
      inspecting = undefined;
      width = w;
      height = h;
      ratio = dpr;
      // The separate wardrobe has no artwork mask. Reuse its spare layer
      // for the silk grain instead of repainting thousands of flecks per move.
      if (cloak) {
        layer.canvas.width = Math.ceil(w);
        layer.canvas.height = Math.ceil(h);
        silk(layer);
      }
      draw();
    },
    down(x: number, y: number) {
      if (mixing.sheen) {
        clearTimeout(fadeTimer);
        mixing.sheen = 0;
        draw();
      }
      const wasOpen =
        looking ||
        choosing ||
        open ||
        book >= 0 ||
        loading ||
        failed ||
        g.overflow ||
        g.finished ||
        festival?.isOpen;
      const t = taps.find(
        (t) => x >= t.x && y >= t.y && x < t.x + t.w && y < t.y + t.h,
      );
      if (t) {
        motion.stop();
        t.action(x, y);
        const p = local(x, y);
        if (
          !wasOpen &&
          !open &&
          !choosing &&
          book < 0 &&
          !loading &&
          !festival?.isOpen &&
          !g.done &&
          p.y >= 36 &&
          p.y < 357
        ) {
          const step = g.guiding ? guideStep(g) : undefined;
          if (!step || (step.pigment >= 0 && mixing.selected === step.pigment))
            mixing.begin(p);
        }
        draw();
      }
    },
    move(x: number, y: number) {
      if (inspecting) {
        if (
          !inspecting.point &&
          Math.hypot(x - inspecting.x, y - inspecting.y) < 6
        )
          return false;
        inspecting.point = { x, y };
        draw();
        return true;
      }
      if (!mixing.move(local(x, y))) return false;
      motion.stop();
      draw();
      return true;
    },
    up(cancel = false) {
      if (inspecting) {
        if (!cancel && !inspecting.point) open = false;
        inspecting = undefined;
        draw();
        return true;
      }
      if (cancel) motion.stop();
      const repaint = cancel || mixing.active || !!mixing.tip;
      const settle = mixing.active && !cancel && !g.overflow;
      if (mixing.active && !cancel) {
        record("stroke");
        if (g.overflow) record("spill");
      }
      mixing.end(cancel);
      if (settle) {
        mixing.sheen = 1;
        fadeTimer = setTimeout(fadeInk, 40);
      }
      if (repaint) draw();
      return repaint;
    },
    hover(x: number, y: number) {
      return taps.some(
        (t) => x >= t.x && y >= t.y && x < t.x + t.w && y < t.y + t.h,
      );
    },
  };
}
