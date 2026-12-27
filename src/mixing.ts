import { brush, type Ctx, ink, milk } from "./brush.ts";
import { colors, Game } from "./core.ts";

export type Point = { x: number; y: number };
// Limit only the cost of repainting paths.
const visiblePaths = 48;
const cx = 241,
  cy = 101;
const inside = (p: Point) =>
  ((p.x - cx) / 99) ** 2 + ((p.y - cy) / 54) ** 2 <= 1;

// On phones a single move event can span the whole dish. Keep the flash
// of unmixed pigment local to the tip, independent of the event rate.
function wetTip(line: Point[]) {
  const tip = [line[line.length - 1]];
  let left = 24;
  for (let i = line.length - 2; i >= 0; i--) {
    const a = line[i + 1],
      b = line[i];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length >= left) {
      tip.push({
        x: a.x + (dx * left) / length,
        y: a.y + (dy * left) / length,
      });
      break;
    }
    tip.push(b);
    left -= length;
  }
  return tip.reverse();
}

// Each contact counts once. Only travel within the dish brings in more pigment.
export class Mixing {
  selected = -1;
  lines: Point[][] = [];
  active = false;
  tip?: Point;
  private start?: Point;
  private length = 0;
  private lightOnly = false;
  private interrupted = false;
  sheen = 0;
  private brushColor = "";
  private game: Game;
  private onStroke?: () => void;
  constructor(g: Game, onStroke?: () => void) {
    this.game = g;
    this.onStroke = onStroke;
  }
  begin(p: Point, lightOnly = false) {
    this.lightOnly = lightOnly;
    if (this.selected < 0 || this.game.overflow || this.game.done) return;
    this.start = p;
    this.length = 0;
    this.active = false;
    if (inside(p)) this.deposit(p);
  }
  private deposit(p: Point) {
    this.interrupted = false;
    this.brushColor = colors[this.selected];
    this.game.add(this.selected);
    this.lines.push([p]);
    this.active = true;
    this.onStroke?.();
  }
  move(p: Point) {
    if (!this.start) return false;
    if (Math.hypot(p.x - this.start.x, p.y - this.start.y) < 2 && !this.tip)
      return false;
    this.tip = p;
    if (inside(p)) {
      if (!this.active) {
        this.deposit(p);
      } else {
        const line = this.lines[this.lines.length - 1],
          prev = line[line.length - 1];
        const distance = Math.hypot(p.x - prev.x, p.y - prev.y);
        if (distance > 1.5) {
          line.push(p);
          if (!this.interrupted && !this.lightOnly) {
            this.length += distance;
            this.game.extendStroke(this.selected, this.length);
          }
          if (line.length > 500) line.splice(0, 100);
        }
      }
    }
    this.interrupted = !inside(p);
    return true;
  }
  end(cancel = false) {
    if (this.active && cancel) {
      this.lines.pop();
      this.game.cancelStroke();
    } else if (this.active) {
      const last = this.lines.length - 1,
        line = this.lines[last];
      if (line.length > 32)
        this.lines[last] = Array.from(
          { length: 32 },
          (_, i) => line[Math.round((i * (line.length - 1)) / 31)],
        );
      if (this.lines.length > visiblePaths) this.lines.shift();
    }
    this.start = this.tip = undefined;
    this.active = false;
  }
  clear() {
    this.end(true);
    this.sheen = 0;
    this.lines = [];
    this.selected = -1;
    this.game.empty();
  }
  reference(c: Ctx, reveal: number) {
    const { path, oval, at } = brush(c);
    const goal = this.game.part.color;
    at(
      54,
      85,
      1,
      () => {
        // Dry brush edges surround an uninterrupted reference color.
        if (reveal < 1) {
          c.beginPath();
          c.rect(-54, -36, 108 * reveal, 72);
          c.clip();
        }
        const shape =
          "M-48 -20 L-32 -22 L-41 -24 Q-18 -25 0 -29 L-6 -26 L37 -29 L28 -26 L48 -26 L37 -22 L49 -22 L46 -17 L50 -14 L48 -3 L51 1 L47 5 L49 13 L45 14 L46 20 L34 20 L42 22 L12 23 L24 25 L-22 26 L-15 24 L-49 27 L-38 24 L-52 24 L-47 20 L-50 14 L-46 9 L-52 5 L-48 -4 L-50 -9 L-44 -10 Z";
        path(shape, goal, "#65401b33", 0.65);
        c.globalAlpha = 0.73;
        path(
          "M-46 -25 Q-1 -31 36 -31 M-26 29 L39 26 M-50 30 L-34 28",
          "",
          goal,
          1.3,
        );
        oval(53, -15, 2, 1.7, goal);
        oval(-48, -29, 1.5, 1.5, goal);
      },
      -0.085,
    );
  }
  paint(c: Ctx, reveal = 1, caption = "目标色") {
    const { path, oval, at, text } = brush(c);
    const mixed = this.game.mixed,
      tone = colors[this.selected];
    this.reference(c, reveal);
    text(caption, 54, 139, 15, "#1e4946", true, true);
    c.save();
    c.shadowColor = "#76431544";
    c.shadowBlur = 6;
    c.shadowOffsetY = 3;
    oval(cx, cy, 108, 63, "#fffdf5", "#718d88");
    c.restore();
    oval(cx, cy, 104, 59, "", "#235c68", 1);
    oval(cx, cy, 101, 56, "", "#235c68", 0.7);
    oval(cx, cy, 98, 53, "#cadbd4");
    oval(cx, cy + 2, 97, 51, "#fffdf5");
    c.save();
    oval(cx, cy, 97, 52);
    c.clip();
    if (mixed) {
      // First put down a translucent wash, then refill the centre of every stroke
      // with the exact scored color. New pigment follows the wet brush tip.
      const stroke = (
        pts: Point[],
        width: number,
        tint: string,
        opacity: number,
      ) => {
        c.globalAlpha = opacity;
        c.beginPath();
        c.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1],
            b = pts[i];
          c.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
        }
        const end = pts[pts.length - 1];
        c.lineTo(end.x, end.y);
        c.lineWidth = width;
        c.strokeStyle = tint;
        c.stroke();
        if (pts.length === 1)
          oval(pts[0].x, pts[0].y, width / 2, width / 2, tint);
      };
      const lines = this.lines.slice(-visiblePaths);

      for (const [index, pts] of lines.entries()) {
        const fresh = index === lines.length - 1;
        for (const [width, opacity] of [
          [58, 0.08],
          [53, 0.18],
          [48, 0.32],
          [42, 0.53],
          [36, 0.77],
          [31, 1],
        ]) {
          stroke(pts, width, mixed, opacity);
        }
        if (fresh && (this.active || this.sheen)) {
          const wet = this.active ? 1 : this.sheen;
          const tail = wetTip(pts);
          stroke(tail, 18, this.brushColor, 0.25 * wet);
          stroke(tail, 9, this.brushColor, 0.38 * wet);
          stroke(
            tail.map((p) => ({ x: p.x, y: p.y - 5 })),
            2.5,
            "#fff9e3",
            0.54 * wet,
          );
          const tip = tail[tail.length - 1];
          c.globalAlpha = 0.48 * wet;
          oval(
            tip.x,
            tip.y,
            12 + (1 - wet) * 12,
            11 + (1 - wet) * 9,
            "",
            "#fff9e3",
            1.3,
          );
        }
      }
    } else if (this.game.inRound) {
      // No swatch, colored line or dab in this dish until deposit() runs.
      const guide = "#396963";
      at(cx, cy - 12, 1, () => {
        if (tone) {
          // Keep the gesture hint neutral when switching colors.
          path(
            "M-16 -5 L-28 -5 M-24 -9 L-28 -5 L-24 -1 M16 -5 L28 -5 M24 -9 L28 -5 L24 -1",
            "",
            guide,
            1.8,
          );
          path(
            "M-6 12 L-13 3 Q-14 0 -11 0 L-5 4 L-5 -11 C-5 -15 0 -15 0 -11 L0 -3 Q3 -6 5 -2 Q9 -4 10 0 Q15 -1 14 5 L12 12 Q11 15 8 15 L-1 15 Q-4 15 -6 12Z",
            "#eff5ec",
            guide,
            1.8,
          );
        } else {
          path("M0 -10 L0 10 M-8 3 L0 11 L8 3", "", guide, 2.4);
        }
      });
      text(
        tone ? "点这里，或来回涂" : "先选一种颜料",
        cx,
        cy + 18,
        15,
        guide,
        true,
        true,
      );
    } else {
      at(cx, cy - 11, 1, () =>
        path(
          "M-38 4 Q-16 -21 3 -8 C17 0 -15 12 -3 -1 Q10 -10 38 -6",
          "",
          "#40766b",
          3.3,
        ),
      );
      text(
        tone ? "在碟里涂一涂" : "蘸取颜料，来回涂抹",
        cx,
        cy + 15,
        14,
        "#396963",
        false,
        true,
      );
    }
    c.restore();
  }
  drawTip(c: Ctx) {
    if (!this.tip) return;
    const { path, at, box } = brush(c);
    at(
      this.tip.x,
      this.tip.y,
      1,
      () => {
        path(
          "M0 0 Q-10 -14 0 -30 L10 -30 Q11 -8 0 0",
          colors[this.selected],
          ink,
          1,
        );
        path("M0 0 Q2 -10 2 -24", "", milk, 0.8);
        box(0, -90, 10, 63, 4, "#b67a36", ink);
        box(0, -40, 10, 13, 1, ink);
        box(0, -38, 10, 2, 0, "#e5bd75");
      },
      0.62,
    );
  }
}
