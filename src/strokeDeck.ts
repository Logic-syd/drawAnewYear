import { wardrobe as originals, type Order } from "./mama.ts";
// Reviewed source pixels only. Recipes are kept out of the game.
const samples: Record<string, [string, number, number, string[]]> = {
  cloak: ["#A74B36", 393, 475, ["jacket", "lilac"]],
  comb: ["#DFC257", 277, 518, []],
  royal: ["#1D456C", 581, 654, ["border"]],
  apron: ["#79A773", 480, 751, ["knot"]],
  peony: ["#D79A9B", 563, 698, ["jacket", "lilac"]],
  border: ["#3E583F", 500, 1138, ["brocade"]],
  jacket: ["#D86B4A", 448, 679, ["lilac"]],
  knot: ["#6599AA", 336, 1189, ["lilac"]],
  brocade: ["#6B2D30", 473, 1106, []],
  lilac: ["#967783", 367, 676, []],
};
export function trialDeck(): (Order & { measuredOpening: true })[] {
  return originals.map((art) => {
    const [color, x, y, separateFrom] = samples[art.id];
    return {
      ...art,
      measuredOpening: true,
      separateFrom,
      parts: [{ ...art.parts[0], x, y, color, sample: [x, y] }],
    };
  });
}
