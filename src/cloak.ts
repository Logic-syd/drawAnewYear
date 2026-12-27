import { brush, type Ctx } from "./brush.ts";
import { hairpiece, flowerPin, ribbonKnot } from "./jewels.ts";
import { apron, skirtEdge, brocadeHem } from "./skirts.ts";
import { royalSleeve, jacket, silkSleeve } from "./tops.ts";
import type { Order } from "./mama.ts";
import { seasonalPieces } from "./seasonPieces.ts";

const pieces: Record<string, (c: Ctx, color: string) => void> = {
  cloak: garment,
  comb: hairpiece,
  royal: royalSleeve,
  apron,
  peony: flowerPin,
  border: skirtEdge,
  jacket,
  knot: ribbonKnot,
  brocade: brocadeHem,
  lilac: silkSleeve,
};

export function drawPiece(c: Ctx, id: string, color: string) {
  (pieces[id] ?? seasonalPieces[id])(c, color);
}

export function verdict(
  score: number,
  attempt: number,
  lesson: Order,
  position = 0,
) {
  // The animation redraws the verdict. Vary it by question and retry, never by frame.
  const pick = (...lines: string[]) =>
    lines[(position + attempt) % lines.length];
  if (score >= 99) return { label: "完全契合", line: lesson.success };
  if (score >= 98)
    return {
      label: "几可乱真",
      line: pick(
        "哎哟，妈这红包都掏出来一半啦！",
        "别搁笔！妈夸你的话都到嘴边了！",
        "就差一丁点！妈都替你着急！",
        "你姨说一模一样，妈偏瞧出一点儿！",
      ),
    };
  if (score >= 95)
    return {
      label: "略有色差",
      line: pick(
        "妈把眼镜一摘，嘿，还真像！",
        "远看挺像。哎，谁让你开大灯的？",
        "差一丢丢！你再哄哄这碟颜料！",
        "先别得意，妈凑近了可看得出来！",
      ),
    };
  if (score >= 90)
    return {
      label: "还差一点",
      line: pick(
        "少来，别拿“差不多”糊弄你亲妈！",
        "再调调，你姨那眼神可比妈还尖！",
        "你把这俩色搁一块儿，还敢说一样？",
        "妈都换好鞋了！你倒是再努把力呀！",
      ),
    };
  if (score >= 80)
    return {
      label: "货不对板",
      line: pick(
        "说吧，这颜色是你爸帮你挑的吧？",
        "好看是好看，妈点的是这个吗？",
        "退货！别撒娇，叫妈也没用！",
        "你自己瞅瞅，咱俩看的是一幅画吗？",
      ),
    };
  return {
    label: "相去甚远",
    line:
      attempt % 3 === 0
        ? lesson.miss
        : pick(
            "你这班非上不可吗？眼都熬花了！",
            "来，妈的老花镜借你戴戴！",
            "你先别画了，给妈做套眼保健操！",
            "小祖宗，妈让你照着画，没让你闭眼画！",
          ),
  };
}

// Centre seam at x=0. Dye, silk folds, embroidery and fastenings are separate layers.
function garment(c: Ctx, color: string) {
  const { oval, at, path } = brush(c);
  const edge = "#a06b2c",
    thread = "#f2cb77";
  function silk(d: string, x: number, w: number, stops: [number, string][]) {
    path(d);
    const g = c.createLinearGradient(x, 0, x + w, 0);
    for (const [t, col] of stops) g.addColorStop(t, col);
    c.fillStyle = g;
    c.fill();
  }
  function flower(x: number, y: number, k: number) {
    at(
      x,
      y,
      k,
      () => {
        for (let i = 0; i < 5; i++)
          at(
            0,
            0,
            1,
            () =>
              path(
                "M0 0 Q-6 -4 -3 -7 Q-1 -9 0 -7 Q3 -10 4 -6 Q5 -3 0 0",
                "#fff2c9",
                edge,
                0.5,
              ),
            i * 1.257,
          );
        oval(0, 0, 2.1, 2.1, "#c27b3d");
      },
      x * 0.04,
    );
  }
  oval(0, 216, 94, 6, "#001c1e55");
  // Dark lacquer hanger
  path("M-8 12 C-10 -1 11 -1 8 10 Q7 14 0 18 L0 28", "", thread, 2.5);
  path(
    "M-56 49 Q-35 36 0 22 Q35 36 56 49 L44 55 Q0 32 -44 55 Z",
    "#68381f",
    "#c19252",
  );
  path("M-37 40 Q0 4 37 40 L20 69 L-20 69Z", "#604034", "#c39254");
  path("M-83 191 Q0 168 83 191 L63 207 Q0 215 -63 207Z", color, edge);
  path("M-83 191 Q0 168 83 191 L63 207 Q0 215 -63 207Z", "#35191483");
  const cut =
    "M-1 48 Q18 43 29 32 C53 37 57 53 62 77 Q74 135 99 184 Q88 195 76 193 Q69 204 51 203 Q39 212 17 209 L4 205 Q6 148 1 101Z";
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    c.shadowBlur = 6;
    c.shadowOffsetY = 3;
    c.shadowColor = "#08121175";
    path(cut, color, "#6e3d2c", 1);
    c.shadowColor = "transparent";
    c.save();
    c.clip();
    silk(cut, 0, 98, [
      [0, "#39131144"],
      [0.09, "#fef4d008"],
      [0.21, "#ffffff2e"],
      [0.38, "#fffadc00"],
      [0.51, "#35112932"],
      [0.61, "#fff2e219"],
      [0.78, "#3b151637"],
      [0.94, "#67231a21"],
      [1, "#fff3d735"],
    ]);
    path(
      "M30 54 Q24 124 39 212 Q14 136 30 54 M48 62 Q49 148 80 206 Q43 172 48 62",
      "#361b212a",
    );
    path(
      "M33 59 Q29 135 52 209 L43 211 Q27 138 33 59 M52 64 Q63 143 96 190 L87 193 Q57 130 52 64",
      "#fff9ec28",
    );
    path(
      "M8 87 Q8 137 17 207 M46 127 Q50 179 69 202 M63 142 L76 186",
      "",
      "#51261d35",
      0.9,
    );
    // Dancing plum branches stitched above the scalloped hem
    at(0, side === 1 ? 0 : 15, side === 1 ? 1 : 0.87, () => {
      path(
        "M93 177 Q74 172 64 161 Q48 144 25 153 M66 162 Q60 146 65 127 M61 150 Q54 141 49 132 M78 172 Q62 171 43 185 M52 176 L36 173 M49 149 L39 140",
        "",
        edge,
        2,
      );
      path(
        "M93 176 Q74 171 64 160 Q48 143 25 152 M65 162 Q59 146 64 127 M77 171 Q61 170 43 184",
        "",
        thread,
        1,
      );
      for (const [x, y, k] of [
        [30, 151, 0.84],
        [39, 140, 0.53],
        [65, 130, 0.75],
        [53, 146, 0.92],
        [49, 132, 0.48],
        [43, 185, 0.76],
        [36, 173, 0.58],
        [64, 172, 0.55],
        [72, 154, 0.4],
      ])
        flower(x, y, k);
      for (const [x, y] of [
        [27, 174],
        [41, 157],
        [66, 116],
        [31, 130],
        [56, 162],
        [27, 190],
        [43, 124],
        [33, 112],
      ])
        oval(x, y, 1, 1, thread, edge, 0.4);
    });
    c.restore();
    path(
      "M0 55 Q5 150 4 205 L17 209 Q39 212 51 203 Q69 204 76 193 Q88 195 99 184",
      "",
      edge,
      3.8,
    );
    path(
      "M0 55 Q5 150 4 205 L17 209 Q39 212 51 203 Q69 204 76 193 Q88 195 99 184",
      "",
      thread,
      2,
    );
    path(
      "M4 55 Q10 150 9 200 Q30 211 50 198 Q67 199 73 188 Q87 191 96 180",
      "",
      edge,
      0.85,
    );
    path(
      "M5 56 Q11 150 10 199 Q30 210 50 197 Q67 198 73 187 Q87 190 96 179",
      "",
      thread,
      0.85,
    );
    // Ermine collar
    path(
      "M0 48 C25 41 22 27 18 23 Q35 21 45 38 Q53 46 48 54 L48 58 L44 57 Q35 66 27 63 L23 65 Q10 62 0 56Z",
      "#f0dec3",
      "#b2885f",
      1,
    );
    path(
      "M1 48 Q26 41 19 24 C35 26 39 34 46 47 L42 45 Q40 54 28 56 L31 53 Q20 60 3 55Z",
      "#fffcf1",
    );
    for (let i = 0; i < 12; i++)
      at(6 + i * 3.4, 56 + Math.sin(i / 3) * 4, 1, () =>
        path("M0 0 Q4 0 6 -4", "", "#fff9e9", 1.8),
      );
    path("M1 57 C38 33 25 69 1 57 C25 62 20 85 11 99", "", edge, 3.2);
    path("M1 57 C38 33 25 69 1 57 C25 62 20 85 11 99", "", thread, 1.3);
    at(
      11,
      97,
      1,
      () => {
        path("M0 1 Q-4 6 -4 19 L0 17 L3 20 L2 8Z", "#cb852b", edge, 0.65);
        oval(0, 0, 3.5, 4, "#7eb4a3", edge, 1);
        oval(-1, -1, 1, 1, "#fff");
      },
      0.25,
    );
    c.restore();
  }
  oval(0, 56, 7, 7, thread, edge);
  oval(0, 56, 4.6, 4.6, "#2c7972", "#eff1ce", 0.8);
  oval(-1.6, 54, 1.25, 1.25, "white");
}

export function displayOrder(
  c: Ctx,
  img: CanvasImageSource,
  lesson: Order,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string | null,
  quote: string,
) {
  const { at, box, oval, path, text } = brush(c);
  const k = w / 350,
    H = h / k;
  at(x, y, k, () => {
    const header = H > 410 ? 78 : 39,
      footer = 31;
    const space = H - header - footer;
    box(-10, 0, 370, H, 8, "#103a3b", "#f2bf6a", 1.4);
    box(-6, 4, 362, H - 8, 6, "", "#ba9559", 0.7);
    const mid = header + space / 2;
    if (H > 410) text("妈 妈 的 新 衣", 175, 24, 17, "#e3b974", true, true);
    text(
      quote,
      175,
      header - 16,
      Math.min(16, 330 / quote.length),
      "#fff2ce",
      true,
      true,
    );
    const [sx, sy, sw, sh] = lesson.focus;
    const iw = Math.min(137, ((space - 13) * sw) / sh),
      ih = (iw * sh) / sw;
    const left = 74 - iw / 2,
      top = mid - ih / 2;
    box(left - 4, top - 5, iw + 8, ih + 10, 1, "#bf985d");
    c.drawImage(img, sx, sy, sw, sh, left, top, iw, ih);
    const part = lesson.parts[0];
    const px = left + ((part.x + 0.5 - sx) * iw) / sw,
      py = top + ((part.y + 0.5 - sy) * ih) / sh;
    oval(px, py, 8, 8, "", "#26170c88", 3);
    oval(px, py, 8, 8, "", "#fffdf1", 1.65);
    for (const v of [top - 4, top + ih + 4]) {
      box(left - 10, v - 3, iw + 20, 6, 2, "#763720", "#ebbd72", 0.85);
      for (const u of [left - 10, left + iw + 6])
        box(u, v - 4, 5, 8, 1, "#deb575", "#472514", 0.8);
    }
    const scale = Math.min(lesson.piece ? 0.975 : 1.02, space / 223);
    const cx = 244;
    at(cx, mid, scale, () => {
      oval(0, 0, 96, 96, "#225250", "#b59754", 0.7);
      oval(0, 0, 92, 92, "", "#bbab7066", 0.7);
      for (const a of [-1, 1])
        at(a * 66, -49, 0.52, () =>
          path(
            "M-42 6 L8 6 Q26 5 18 -6 Q12 -12 7 -6 Q5 0 14 -1 M-31 13 L39 13 M-14 6 C-43 -4 -21 -34 -3 -20 Q24 -40 30 -9",
            "",
            "#e4bd7177",
            2,
          ),
        );
      at(0, -111, 1, () =>
        drawPiece(c, lesson.piece ?? lesson.id, color || "#fffdfa"),
      );
    });
    text("看原画  ⤢", 74, H - 17, 13, "#ffe7ac", true, true);
    text(
      (color ? "我的" : "待染的") + part.name.slice(2),
      cx,
      H - 17,
      13,
      "#ffe7ac",
      true,
      true,
    );
  });
}
