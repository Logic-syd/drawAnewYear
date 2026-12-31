import { lab, pigments } from "../../src/core.ts";
import { hex } from "../analyze.ts";
import { phoneBox } from "../autoFrame.ts";
import type { Textile } from "../fabric/texture.ts";
import { webRecipe } from "./webRecipe.ts";

type Reading = { near: number; screens: number[] };
export type Probe = (x: number, y: number, color: string) => Reading;
type Mark = { sample: number[]; color: string };
export type Proof = {
  engine: "0.2";
  status: "stable" | "review" | "moved" | "blocked";
  reading?: Reading;
  previous?: Mark & Reading;
  reason?: string;
};
type Verified = Textile & { web: Proof };
const distance = (a: number[], b: number[]) =>
  100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Pixel centres, not the white outline. Component medians only estimate
// what is visible; a target must always come from a single source pixel.
export function medianHex(src: ImageData, u: number, v: number, r: number) {
  const { width, height, data } = src;
  const bins = new Uint32Array(768);
  let count = 0;
  for (
    let y = Math.max(0, Math.ceil(v - r - 0.5));
    y <= Math.min(height - 1, v + r - 0.5);
    y++
  )
    for (
      let x = Math.max(0, Math.ceil(u - r - 0.5));
      x <= Math.min(width - 1, u + r - 0.5);
      x++
    ) {
      if ((x + 0.5 - u) ** 2 + (y + 0.5 - v) ** 2 > r * r) continue;
      const i = 4 * (x + y * width);
      if (!data[i + 3]) continue;
      for (let j = 0; j < 3; j++) bins[256 * j + data[i + j]]++;
      count++;
    }
  if (!count) throw Error("白圈超出画面");
  const rgb = new Uint8ClampedArray(3);
  for (let j = 0; j < 3; j++) {
    let n = 0,
      lo = -1;
    for (let i = 0; i < 256; i++) {
      n += bins[256 * j + i];
      if (n * 2 < count) continue;
      if (n * 2 === count) {
        if (lo < 0) lo = i;
        continue;
      }
      rgb[j] = lo >= 0 ? Math.round((i + lo) / 2) : i;
      break;
    }
  }
  return hex(rgb, 0);
}

const peak = ({ near, screens }: Reading) => Math.max(near, ...screens);
const resolve = (
  p: Textile,
  proof: Proof,
  solution: ReturnType<typeof webRecipe>,
): Verified => {
  if (!solution) {
    const reason = proof.reason ?? "网页配方未通过 7 至 20 笔验证";
    return {
      ...p,
      passed: false,
      recipe: [],
      score: 0,
      mixed: "",
      web: { ...proof, status: "blocked", reason },
      fabric: p.fabric && {
        ...p.fabric,
        reasons: [...p.fabric.reasons, reason],
      },
    };
  }
  return {
    ...p,
    recipe: solution.steps.map((i) => pigments[i]),
    mixed: solution.color,
    score: solution.score,
    web: proof,
  };
};

// Try only an adjacent patch of the very same panel. A screen warning
// alone is not grounds to discard a readable garment (e.g. shaded folds).
export function verifyColour(
  src: ImageData,
  p: Textile,
  read: Probe,
  owns: (x: number, y: number) => boolean,
  accept: (
    trial: Textile,
    recipe: NonNullable<ReturnType<typeof webRecipe>>,
  ) => Textile | undefined = (t) => t,
): Verified {
  const [x0, y0] = p.sample,
    f = p.frame;
  const at = (x: number, y: number) => hex(src.data, 4 * (x + y * src.width));
  if (
    !f?.localSample ||
    !f.file ||
    !p.garment?.owner ||
    !f.localSample.every((n, i) => n >= 0 && n < f.focus[i + 2]) ||
    f.owner !== p.garment.owner ||
    ![x0, y0].every(Number.isInteger) ||
    x0 < 0 ||
    y0 < 0 ||
    x0 >= src.width ||
    y0 >= src.height ||
    x0 !== f.focus[0] + f.localSample[0] ||
    y0 !== f.focus[1] + f.localSample[1] ||
    !src.data[4 * (x0 + y0 * src.width) + 3] ||
    at(x0, y0) !== p.color
  )
    return resolve(
      p,
      { engine: "0.2", status: "blocked", reason: "圈心与原画取色不一致" },
      undefined,
    );
  const prev = p.recipe.map((name) => pigments.indexOf(name));
  const solution = webRecipe(p.color, prev);
  const reading = read(x0, y0, p.color);
  const clear = peak(reading) < 3;
  const original = resolve(
    p,
    { engine: "0.2", status: clear ? "stable" : "review", reading },
    solution,
  );
  if (clear || !solution || !p.passed || p.fabric?.reasons.length || f.small)
    return original;
  const [left, top, w, h] = f.focus;
  const scale = Math.min(phoneBox.width / w, phoneBox.height / h);
  const radius = 8 / scale,
    reach = 12 / scale,
    point = lab(p.color);
  const candidates = [];
  for (
    let y = Math.max(top, Math.ceil(y0 - reach));
    y <= Math.min(top + h - 1, y0 + reach);
    y++
  )
    for (
      let x = Math.max(left, Math.ceil(x0 - reach));
      x <= Math.min(left + w - 1, x0 + reach);
      x++
    ) {
      const d = Math.hypot(x - x0, y - y0);
      if (
        !d ||
        d > reach ||
        !owns(x, y) ||
        !src.data[4 * (x + y * src.width) + 3]
      )
        continue;
      const margin =
        Math.min(
          x + 0.5 - left,
          y + 0.5 - top,
          left + w - x - 0.5,
          top + h - y - 0.5,
        ) * scale;
      if (margin < 10) continue;
      const color = at(x, y),
        shift = distance(point, lab(color));
      if (shift > 1) continue;
      candidates.push({
        x,
        y,
        margin,
        color,
        penalty: shift * 0.35 + (0.15 * d) / reach,
      });
    }
  let best: Verified | undefined,
    cost = Infinity,
    checked = 0;
  for (const { x, y, margin, color, penalty } of candidates.sort(
    (a, b) => a.penalty - b.penalty,
  )) {
    if (penalty >= cost || checked >= 96) break;
    // Check the entire disk and the path between points, including small
    // occlusions and another wearer's similar dye.
    let inside = true;
    for (let j = 1; j <= Math.ceil(reach) && inside; j++)
      inside = owns(
        Math.round(x0 + ((x - x0) * j) / Math.ceil(reach)),
        Math.round(y0 + ((y - y0) * j) / Math.ceil(reach)),
      );
    for (let dy = -Math.floor(radius); dy <= radius && inside; dy++) {
      const span = Math.floor(Math.sqrt(radius ** 2 - dy ** 2));
      for (let dx = -span; dx <= span; dx++)
        if (!owns(x + dx, y + dy)) {
          inside = false;
          break;
        }
    }
    if (!inside) continue;
    checked++;
    const next = read(x, y, color);
    const max = peak(next);
    if (max >= 3 || max + penalty >= cost) continue;
    const recipe = webRecipe(color, solution.steps);
    if (!recipe) continue;
    const trial = accept(
      {
        ...p,
        sample: [x, y],
        color,
        frame: {
          ...f,
          margin: Math.round(100 * margin) / 100,
          localSample: [x - left, y - top],
        },
      },
      recipe,
    );
    if (
      !trial ||
      trial.sample[0] !== x ||
      trial.sample[1] !== y ||
      trial.color !== color
    )
      continue;
    best = resolve(
      trial,
      {
        engine: "0.2",
        status: "moved",
        reading: next,
        previous: { sample: p.sample.slice(), color: p.color, ...reading },
      },
      recipe,
    );
    cost = max + penalty;
  }
  return best ?? original;
}

export const screens = [
  [392, 674, 2],
  [320, 568, 2],
  [390, 844, 3],
  [430, 932, 2],
] as const;

// Project a clean image once per viewport, then probe all candidates
// without compositing the outlines. The independent game replay checks
// these coordinates against displayOrder, including device pixel phase.
export function phoneProof(
  src: ImageData,
  focus: number[],
  radius = 20,
  display?: CanvasImageSource,
): Probe {
  const [sx, sy, sw, sh] = focus;
  const source = display ?? new OffscreenCanvas(src.width, src.height);
  if (source instanceof OffscreenCanvas && !display)
    source.getContext("2d")!.putImageData(src, 0, 0);
  const views = screens.map(([width, height, d]) => {
    const k = Math.min((width - 36) / 350, (height - 12) / 790, 1.17);
    const h = Math.min(height - 519 * k, 420 * k),
      H = h / k;
    const header = H > 410 ? 78 : 39,
      space = H - header - 31;
    const iw = Math.min(137, ((space - 13) * sw) / sh),
      ih = (iw * sh) / sw;
    const left = 74 - iw / 2,
      top = header + space / 2 - ih / 2;
    const x = width / 2 - 175 * k,
      y = (height - h - 519 * k) / 2 + 64 * k;
    const c = new OffscreenCanvas(
      Math.ceil((width * d) / 2),
      Math.ceil((y + h) * d),
    ).getContext("2d", { willReadFrequently: true })!;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.translate(x, y);
    c.scale(k, k);
    c.drawImage(source, sx, sy, sw, sh, left, top, iw, ih);
    const m = c.getTransform(),
      image = c.getImageData(0, 0, c.canvas.width, c.canvas.height);
    c.canvas.width = 0;
    return (x: number, y: number) =>
      medianHex(
        image,
        m.e + m.a * (left + ((x + 0.5 - sx) * iw) / sw),
        m.f + m.d * (top + ((y + 0.5 - sy) * ih) / sh),
        5.9 * m.a,
      );
  });
  if (source instanceof OffscreenCanvas && !display) source.width = 0;
  return (x, y, color) => {
    const target = lab(color),
      gap = (color: string) => distance(target, lab(color));
    return {
      near: gap(medianHex(src, x + 0.5, y + 0.5, radius)),
      screens: views.map((sample) => gap(sample(x, y))),
    };
  };
}
