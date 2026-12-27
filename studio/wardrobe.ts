import { hex } from "./analyze.ts";
import { wardrobe } from "../src/mama.ts";
import type { Swatch } from "./palette.ts";

// Editorial decisions for 妈妈的新衣. A title belongs to a particular object in
// the painting, never to the color alone. Coordinates refer to the 1440px base.
const reviews: [
  painting: string,
  width: number,
  height: number,
  x: number,
  y: number,
  color: string,
  location: string,
  title: string | null,
][] = [
  ["双美采枣图", 849, 1440, 499, 660, "#A6783D", "腰间的束带", "棕金腰带"],
  ["早生贵子", 812, 1440, 161, 1135, "#E6C24D", "童子的裤脚", null],
];

for (const {
  title,
  w,
  h,
  parts: [part],
  location,
} of wardrobe) {
  reviews.push([title, w, h, part.x, part.y, part.color, location, part.name]);
}

export function reviewDyes(
  source: string,
  [width, height]: number[],
  colors: Swatch[],
): Swatch[] {
  const name = source
    .split(/[\\/]/)
    .pop()!
    .replace(/^\d+-/, "")
    .replace(/\.[^.]+$/, "");
  const match = reviews.find(
    ([painting, w, h]) => painting === name && w === width && height === h,
  );
  if (!match) return colors;
  const [, , , x, y, color, location, title] = match;
  return colors.map((p) =>
    p.color === color && p.sample[0] === x && p.sample[1] === y
      ? { ...p, subject: { location, title } }
      : p,
  );
}

// Keep the full composition unless a known analysis base matches the
// reviewed pixel. The former skirt crop cut both embroidered sleeves off.
export function framing({ width, height, data }: ImageData) {
  const art = wardrobe.find(
    ({ w, h, parts: [p] }) =>
      w === width && h === height && hex(data, 4 * (p.y * w + p.x)) === p.color,
  );
  if (art?.id === "border") return [232, 103, 515, 947];
  // Include the shoulders and upper robe as well as the opening at the hem.
  if (art?.id === "brocade") return [189, 222, 546, 1092];
  return art?.focus ?? [0, 0, width, height];
}
