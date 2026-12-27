// Pick a place to *show* the selected fabric. This runs after choosing the
// wearer, garment and frame. Coordinates are relative to that garment, so
// a distant standing figure and a cropped seated portrait use the same rule.
import { lab } from "../../src/core.ts";
import type { Garment } from "../garmentDyes.ts";
import { clamp, type Textile } from "../fabric/texture.ts";

export type Preference = (
  x: number,
  y: number,
  dye: number[],
) => number | undefined;

export function markerPreference(
  { width, height }: Pick<ImageData, "width" | "height">,
  p: Textile,
  region: Garment,
): Preference | undefined {
  const { wearer, label, polygons } = region;
  if (
    !wearer ||
    wearer.kind !== "女子" ||
    wearer.disputed ||
    wearer.id !== region.owner ||
    region.excluded ||
    !p.frame?.file ||
    p.frame.owner !== region.owner ||
    p.frame.small ||
    !p.cloth ||
    !p.passed
  )
    return;
  // A named detail (hem, cuff, sash...) already tells us where to look.
  const lower = /(?:长裙|围裙|裤装|下装)$/.test(label);
  if (!lower && !["外袍", "外衣", "上衣", "披风", "马甲"].includes(label))
    return;
  const vertices = polygons.flat();
  const xs = vertices.map(([x]) => x),
    ys = vertices.map(([, y]) => y);
  const left = Math.min(...xs),
    right = Math.max(...xs);
  // Raised sleeves or a hood may start above the head. Never seek the
  // shoulder by measuring down from an upraised hand.
  const top = Math.max(Math.min(...ys), wearer.face[1]);
  const bottom = Math.max(...ys);
  if (bottom <= top || right <= left) return;
  const depth = (y: number) =>
    ((1000 * (y + 0.5)) / height - top) / (bottom - top);
  const side = (x: number) =>
    Math.abs(((1000 * (x + 0.5)) / width - left) / (right - left) - 0.5);
  const [x0, y0] = p.sample;
  const start = depth(y0),
    edge = side(x0);
  // Keep a clear sleeve or the side of a skirt. There is no global ban
  // on low points, especially when the requested item is itself trousers.
  if (
    lower
      ? start < 0.56 && (edge >= 0.14 || start < 0.36)
      : start < 0.5 || (edge >= 0.2 && start < 0.61)
  )
    return;
  const limit = Math.min(0.56, start - (lower ? 0.04 : 0.12));
  const [l, a, b] = lab(p.color);
  const tolerance = Math.min(0.022, 0.007 + 0.38 * Math.hypot(a, b));
  return (x, y, [u, v, t]) => {
    const h = depth(y),
      d = side(x);
    if (h < 0 || h > limit) return;
    if (lower && d < 0.12) return;
    const distance = Math.hypot(l - u, a - v, b - t);
    if (distance > 0.042 || Math.hypot(a - v, b - t) > tolerance) return;
    // Prefer a broad upper arm or an off-centre panel. Keep a little
    // distance from the edge and let measured cloth quality break ties.
    const vertical = clamp(1 - Math.abs(h - 0.24) / 0.36);
    const lateral = clamp(1 - Math.abs(d - 0.26) / 0.27);
    return (
      0.37 * vertical +
      0.2 * lateral -
      12 * distance +
      (distance === 0 ? 0.16 : 0)
    );
  };
}
