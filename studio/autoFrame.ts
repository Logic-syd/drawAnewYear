// Final presentation is deliberately downstream of colour choice and scoring.
// Only the predicted scene and real pixel samples are available to this module.
import { propose } from "./framing/propose.mjs";
import { usableDye, type Swatch } from "./palette.ts";
import type { Scene } from "./scene.ts";
import type { Garment } from "./garmentDyes.ts";

type Size = [number, number];
type Focus = [number, number, number, number];
export type ClothingFrame = {
  index: number;
  owner: number;
  prompt: string;
  mode: "full" | "detail";
  focus: Focus;
  areaPercent: number;
  displayArea: number;
  small: boolean;
  localSample?: Size;
  margin?: number;
  warning?: string;
  file?: string; // relative to the ZIP root, always the clean image
};
export type FramedSwatch = Swatch & {
  frame?: ClothingFrame;
  selectionFocus?: number[];
};

// Minimum design box among supported phone layouts, in game units.
// Kept separate from the independent geometry oracle used by the gate.
export const phoneBox = {
  width: 137,
  height: 667 / ((667 - 12) / 790) - 519 - 39 - 31 - 13,
};
const scale = (w: number, h: number) =>
  Math.min(phoneBox.width / w, phoneBox.height / h);
const round = (n: number) => Math.round(n * 100) / 100;

// Union at source resolution on the fixed 300x300 sampling grid. Shade,
// embroidery, disconnected sleeves and overlapping polygons all count.
function fabricArea(size: Size, polygons: Garment["polygons"]) {
  const n = 300;
  const grid = new Uint8Array(n * n);
  // Compare cell centres in the same coordinate system as the contour.
  // Rounding an edge first can move a centre exactly on it to the other side.
  const centers = Array.from({ length: n }, (_, i) => 1000 * ((i + 0.5) / n));
  for (const poly of polygons) {
    for (let row = 0; row < n; row++) {
      const scan = centers[row];
      const edges: number[] = [];
      for (let j = 0; j < poly.length; j++) {
        const [x, y] = poly[j],
          [u, v] = poly[(j + poly.length - 1) % poly.length];
        if (y > scan !== v > scan)
          edges.push(x + ((scan - y) * (u - x)) / (v - y));
      }
      edges.sort((a, b) => a - b);
      let col = 0;
      for (let k = 0; k + 1 < edges.length; k += 2) {
        while (col < n && centers[col] < edges[k]) col++;
        const start = col;
        while (col < n && centers[col] < edges[k + 1]) col++;
        grid.fill(1, row * n + start, row * n + col);
      }
    }
  }
  return grid.reduce((s, v) => s + v, 0) * ((size[0] * size[1]) / n ** 2);
}

function safeCrop([W, H]: Size, focus: Focus, g: Garment) {
  const [x, y, w, h] = focus;
  if (
    !focus.every(Number.isSafeInteger) ||
    w <= 0 ||
    h <= 0 ||
    x < 0 ||
    y < 0 ||
    x + w > W ||
    y + h > H
  )
    return false;
  const [a, b] = g.wearer!.face;
  const u = (W * a) / 1000,
    v = (H * b) / 1000;
  if (
    x > Math.max(0, u - 0.06 * w) ||
    y > Math.max(0, v - 0.08 * h) ||
    x + w < Math.min(W, u + 0.06 * w) ||
    y + h < Math.min(H, v + 0.06 * h)
  )
    return false;
  return g.polygons.every((poly) =>
    poly.every(([i, j]) => {
      const px = (W * i) / 1000,
        py = (H * j) / 1000;
      return px >= x && px <= x + w && py >= y && py <= y + h;
    }),
  );
}

export function prepareFrames(
  size: Size,
  scene: Scene,
  colors: Swatch[],
  folder: string,
) {
  const faces = scene.people.map((p) => p.face);
  const picks = new Map(colors.map((p) => [p.garment?.index, p]));
  const frames = scene.regions.map((g, index): ClothingFrame => {
    const pick = picks.get(index);
    const person = g.wearer!;
    const proposed = propose({
      size,
      polygons: g.polygons,
      face: person.face,
      faces,
      anchors: g.anchors,
      sample: pick?.sample,
    });
    const full: Focus = [0, 0, ...size];
    const focus = safeCrop(size, proposed, g) ? proposed : full;
    const [x, y, w, h] = focus;
    const area = fabricArea(size, g.polygons),
      fraction = area / (w * h),
      pixels = area * scale(w, h) ** 2;
    const frame: ClothingFrame = {
      index,
      owner: person.id,
      prompt: person.cue + "身上的" + g.label,
      mode: w === size[0] && h === size[1] ? "full" : "detail",
      focus,
      areaPercent: round(fraction * 100),
      displayArea: round(pixels),
      small: fraction < 0.03 || pixels < 360,
    };
    if (pick) {
      const [a, b] = pick.sample;
      const u = a - x + 0.5,
        v = b - y + 0.5;
      const margin = Math.min(u, v, w - u, h - v) * scale(w, h);
      frame.localSample = [a - x, b - y];
      frame.margin = round(margin);
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || margin < 10) {
        frame.warning = "白圈靠边";
      } else if (usableDye(pick)) {
        frame.file =
          folder +
          "/" +
          (frame.mode === "full"
            ? "image.png"
            : "frames/" + (index + 1) + ".png");
      }
    }
    return frame;
  });
  const swatches = colors.map((p): FramedSwatch => {
    if (!p.garment) return p;
    const frame = frames[p.garment.index];
    if (!frame) throw Error("衣物和取景编号不一致");
    return {
      ...p,
      selectionFocus: p.focus,
      focus: frame.focus,
      frame,
      garment: frame.warning
        ? { ...p.garment, excluded: p.garment.excluded || frame.warning }
        : p.garment,
    };
  });
  return { frames, swatches };
}
