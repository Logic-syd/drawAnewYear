import { swatchChoices } from "../portrait/checks.mjs";

// A separate, optional human study. Use the actual cue and type from the
// workshop, without a colour clue. Never use a human trial to fill an
// automatic miss or count the absence of ballots as agreement.
export function makePlaytest(images, rows) {
  const byId = new Map(images.map((i) => [i.id, i]));
  return rows.flatMap((r) => {
    if (r.error || (r.split === "development" && !r.legacy)) return [];
    const { image, src } = byId.get(r.id);
    return r.targets.flatMap((t, k) => {
      if (!t.main || !r.roles.targets[k] || !t.ready) return [];
      const ink = r.items.find(
        (p) => p.target === k && p.usable && !p.notes.length,
      );
      if (!ink) return [];
      const { label, wearer } = ink.garment;
      const { polygons } = r.ref.targets[k];
      return [
        {
          id: r.id + "-" + k,
          title: r.title,
          image,
          size: r.size,
          focus: ink.focus,
          polygons,
          prompt: "请点出" + wearer.cue + "身上的" + label + "。",
          colors: swatchChoices(src, polygons, ink.color),
        },
      ];
    });
  });
}
