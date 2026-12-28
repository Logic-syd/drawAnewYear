import svgpath from "svgpath";
export const ink = "#1c3938",
  red = "#b51e1b",
  gold = "#deac58",
  milk = "#fff5dc";
export type Ctx = CanvasRenderingContext2D;
const cache = new Map<string, ReturnType<typeof svgpath>["segments"]>();
export function brush(c: Ctx) {
  function paint(f = "", s = "", w = 1.6) {
    if (f) {
      c.fillStyle = f;
      c.fill();
    }
    if (s) {
      c.strokeStyle = s;
      c.lineWidth = w;
      c.stroke();
    }
  }
  function path(d: string, f = "", s = "", w = 1.6) {
    let seg = cache.get(d);
    if (!seg) {
      const p = svgpath(d).abs().unshort().unarc();
      if (p.err) throw Error(p.err);
      seg = p.segments;
      cache.set(d, seg);
    }
    c.beginPath();
    for (const a of seg) {
      switch (a[0]) {
        case "M":
          c.moveTo(a[1], a[2]);
          break;
        case "L":
          c.lineTo(a[1], a[2]);
          break;
        case "C":
          c.bezierCurveTo(a[1], a[2], a[3], a[4], a[5], a[6]);
          break;
        case "Q":
          c.quadraticCurveTo(a[1], a[2], a[3], a[4]);
          break;
        case "Z":
        case "z":
          c.closePath();
          break;
        default:
          throw Error(a[0]);
      }
    }
    paint(f, s, w);
  }
  function box(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    f = "",
    s = "",
    lw = 1,
  ) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
    paint(f, s, lw);
  }
  function oval(
    x: number,
    y: number,
    a: number,
    b: number,
    f = "",
    s = "",
    w = 1.4,
  ) {
    c.save();
    c.translate(x, y);
    c.scale(1, b / a);
    c.beginPath();
    c.arc(0, 0, a, 0, Math.PI * 2);
    c.restore();
    paint(f, s, w);
  }
  function at(x: number, y: number, k: number, draw: () => void, angle = 0) {
    c.save();
    c.translate(x, y);
    c.scale(k, k);
    c.rotate(angle);
    draw();
    c.restore();
  }
  function text(
    t: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    bold = false,
    serif = false,
    maxWidth?: number,
  ) {
    const weight = bold ? "bold " : "";
    const face = serif ? 'px "Noto Serif CJK SC",serif' : "px sans-serif";
    c.font = weight + size + face;
    if (maxWidth) {
      const width = c.measureText(t).width;
      if (width > maxWidth) c.font = weight + (size * maxWidth) / width + face;
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = color;
    c.fillText(t, x, y);
  }
  return { path, box, oval, at, text };
}
