import { brush, type Ctx } from "./brush.ts";

// Paths are in the native 600 x 1121 coordinate system. Preserve the embroidered
// collar, cuffs, tassels, jade trim and the silhouette of the hand mirror.
export const masks = [
  `M431 407 L504 448 L535 582 L512 627 L511 698 L554 692 L585 732 L429 785 L421 757 L392 758 L329 863 L302 935 L332 946 L283 977 L204 948 L231 786 L283 719 L317 703 L310 674 L324 648 L321 604 L344 548 L366 550 L351 606 L375 621 L383 632 L388 550 L396 526 L380 490 L364 473 L387 440 L396 505 L403 531 L424 530 L427 499 Z`,
  `M118 1044 Q121 1021 174 1000 L211 973 L225 955 L235 934 L269 951 L242 960 Q269 990 324 950 L286 936 Q302 794 378 749 L442 706 Q480 689 492 644 L489 716 L481 709 L476 680 L468 705 L457 721 L461 746 Q439 753 421 782 Q421 859 434 918 L409 929 L406 964 L409 969 L373 1005 L361 1004 L360 1015 L331 1028 L318 1026 L315 1040 Q281 1038 245 1050 Q220 1054 198 1036 Q143 1051 118 1044Z
M196 909 Q212 833 234 781 Q245 765 286 744 L399 680 C370 723 288 761 271 799 L219 919 L215 926 L204 923 L217 907Z`,
  `M112 631 L112 577 L123 571 L111 570 L199 509 L225 509 L226 504 L237 504 L238 517 L263 517 L265 576 L176 637 L112 637Z`,
];
export function portrait(c: Ctx, image: CanvasImageSource) {
  const w = 600,
    h = 1121;
  const { path } = brush(c);
  const layers = masks.map((d) => {
    c.clearRect(0, 0, w, h);
    path(d, "white");
    return c.getImageData(0, 0, w, h).data;
  });
  c.drawImage(image, 0, 0, w, h);
  const original = c.getImageData(0, 0, w, h);
  const pixels = c.getImageData(0, 0, w, h);
  // Precompute coverage and local luminance variation once per image.
  const regions = layers.map((layer, j) => {
    const offsets: number[] = [],
      weights: number[] = [],
      tones: number[] = [];
    const src = original.data;
    for (let i = 0; i < src.length; i += 4) {
      if (!layer[i + 3]) continue;
      const r = src[i],
        g = src[i + 1],
        b = src[i + 2];
      const l = 0.25 * r + 0.6 * g + 0.15 * b;
      const clamp = (v: number) => Math.max(0, Math.min(1, v));
      const cover =
        j === 0
          ? clamp((b - r - 17) / 35)
          : j === 1
            ? clamp((r - b + 45) / 22) * clamp((l - 85) / 55)
            : 1;
      if (!cover) continue;
      offsets.push(i);
      weights.push((cover * layer[i + 3]) / 255);
      const value = l - [78, 215, 95][j];
      tones.push(
        Math.max(
          -0.94,
          Math.min(
            0.7,
            value / (value < 0 ? [80, 136, 100][j] : [135, 110, 120][j]),
          ),
        ),
      );
    }
    return { offsets, weights, tones };
  });
  let last = "";
  return (fills: (string | null | undefined)[] | null) => {
    const key =
      fills?.map((v) => (v === null ? "blank" : v)).join() ?? "original";
    if (key === last) return;
    last = key;
    pixels.data.set(original.data);
    fills?.forEach((hex, j) => {
      if (hex === undefined) return;
      const { offsets, weights, tones } = regions[j];
      // An empty region is unpainted paper. Preserve only a hint of the deepest folds.
      const rgb =
        hex === null
          ? [255, 255, 255]
          : [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      for (let a = 0; a < offsets.length; a++) {
        const t = hex === null ? Math.min(0, tones[a] + 0.09) * 0.16 : tones[a],
          u = weights[a];
        for (let k = 0; k < 3; k++) {
          const i = offsets[a] + k,
            v = rgb[k];
          pixels.data[i] =
            original.data[i] * (1 - u) + u * (v + t * (t < 0 ? v : 255 - v));
        }
      }
    });
    c.putImageData(pixels, 0, 0);
  };
}

import { outlines } from "./outlines.ts";
// Preserve the original value variation and leave all other pixels untouched.
import type { Artwork } from "./gallery.ts";
export function artwork(c: Ctx, img: CanvasImageSource, art: Artwork) {
  const { w, h, parts } = art;
  c.canvas.width = w;
  c.canvas.height = h;
  if (art.id === "mirror") return portrait(c, img);
  c.drawImage(img, 0, 0, w, h);
  const src = c.getImageData(0, 0, w, h),
    dest = c.getImageData(0, 0, w, h);
  const masks = outlines[art.id]?.map((d) => {
    c.clearRect(0, 0, w, h);
    brush(c).path(d, "white");
    const alpha = c.getImageData(0, 0, w, h).data;
    const pixels: number[] = [];
    for (let i = 3; i < alpha.length; i += 4) if (alpha[i]) pixels.push(i - 3);
    return { alpha, pixels };
  });
  if (masks) c.putImageData(src, 0, 0);
  let key = "";
  return (fills: (string | null | undefined)[] | null) => {
    const j = fills?.findIndex((v) => v !== undefined) ?? -1;
    const hex = fills?.[j];
    const next = j + ":" + hex;
    if (next === key) return;
    key = next;
    dest.data.set(src.data);
    if (hex !== undefined) {
      const { x, y, r, sample, color } = parts[j];
      const radius = Math.round(r * 1.52);
      const rgb = (s: string) =>
        [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
      const base = rgb(color),
        paint = rgb(hex ?? "#ffffff");
      if (masks) {
        const { alpha, pixels } = masks[j];
        for (const i of pixels) {
          const coverage = alpha[i + 3] / 255;
          for (let k = 0; k < 3; k++) {
            const old = src.data[i + k];
            const tint =
              hex === null ? 244 + old * 0.043 : paint[k] + old - base[k];
            dest.data[i + k] = old + (tint - old) * coverage;
          }
        }
        c.putImageData(dest, 0, 0);
        return;
      }
      const cx = (x + sample[0]) / 2,
        cy = (y + sample[1]) / 2;
      for (
        let v = Math.max(0, Math.floor(cy - radius));
        v < Math.min(h, cy + radius);
        v++
      )
        for (
          let u = Math.max(0, Math.floor(cx - radius));
          u < Math.min(w, cx + radius);
          u++
        ) {
          const t = Math.hypot(u - cx, v - cy) / radius;
          if (t > 1) continue;
          const i = (v * w + u) * 4;
          const a = Math.min(1, (1 - t) * 9);
          for (let k = 0; k < 3; k++) {
            const old = src.data[i + k];
            const value =
              hex === null ? 247 + old * 0.031 : paint[k] + old - base[k];
            dest.data[i + k] = old + (value - old) * a;
          }
        }
    }
    c.putImageData(dest, 0, 0);
  };
}
