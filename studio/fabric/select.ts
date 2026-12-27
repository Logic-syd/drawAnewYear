// Rerank only existing usable pieces, using local textile evidence.
// Ignore metadata, captions, source order within a batch and other paintings.
import { curate as propose, priority as before } from "../curate.ts";
import { planDyes, usableDye } from "../palette.ts";
import { clamp, examine, painting, round, type Textile } from "./texture.ts";
export type { Textile as Curated };
export const priority = (p: Textile) => p.fabric?.rank || before(p);

// Keep questionable scans available for later work, separate from the
// ready-to-use set. No test annotation or model audit is needed here.
export function risks(p: Textile) {
  const { frame: v, fabric: f, garment: g, cloth: c } = p;
  if (!f || !v || !g || !c) return ["衣料证据不足"];
  const reasons: string[] = [];
  if (v.small || !usableDye(p)) reasons.push("题面中衣物太小或配方未通过");
  if (f.overlap > 0.04) reasons.push("白圈接近另一人的衣物");
  if (f.interior < 0.68 || f.ring < 0.43 || f.core < 0.55)
    reasons.push("白圈内混入了较多其他颜色");
  if (f.field < 0.085 && f.support < 0.24 && f.ring < 0.65)
    reasons.push("纹样密，底色较零碎");
  if (f.ground > 0.4 && f.ground + 0.05 > f.support && f.ring < 0.8)
    reasons.push("衣色和周围画色太接近");
  if (
    g.label === "上衣" &&
    v.localSample &&
    v.localSample[1] > 0.7 * v.focus[3]
  ) {
    const ys = g.polygons.flat().map((q) => q[1]);
    if (Math.max(...ys) - Math.min(...ys) > 480)
      reasons.push("取色靠近下摆，上衣和长袍容易混淆");
  }
  if (g.tone && !["白", "灰", "黑"].includes(g.tone) && c.affinity < 0.4)
    reasons.push("画中实色和识别色系差得较远");
  return reasons;
}
export const recommended = (p: Textile) =>
  !!p.fabric &&
  p.fabric.reasons.length === 0 &&
  usableDye(p) &&
  !p.frame?.small;

// The scene identifies the main wearer. A sleeve on a bystander should
// not win just because it has an easier-to-sample colour. Compare competing
// panels on the same woman, treating the first ranking as a prior.
export function rankWithin(swatches: Textile[]) {
  const eligible = swatches.filter((p) => usableDye(p) && !p.frame?.small);
  const prior = (p: Textile) => p.cloth?.rank ?? before(p);
  const a = eligible
    .slice()
    .sort((x, y) => prior(y) - prior(x) || x.color.localeCompare(y.color))[0];
  const g = a?.garment,
    f = a?.fabric,
    c = a?.cloth;
  if (!a || !g || !f || !c) return;
  for (const p of eligible) {
    const t = p.fabric,
      b = p.garment,
      k = p.cloth;
    if (!t || !k || !b || !p.frame || !a.frame) continue;
    t.rank = k.rank;
    delete t.basis;
    if (
      p === a ||
      b.owner !== g.owner ||
      ["衣袖", "裙摆", "披帛"].includes(b.label)
    )
      continue;
    // A very small contrasting ornament cannot replace a whole coat.
    const size = b.pixels / g.pixels;
    const broad = clamp((size - 0.4) / 0.32);
    const clearer = clamp(
      (c.affinity < 0.5 ? k.affinity - c.affinity : 0) / 0.29,
    );
    const match = g.tone === b.tone ? clearer : 0;
    // A cast similar to the paper or setting is only a concern if
    // another substantial garment separates better on the same wearer.
    const blends =
      clamp((f.ground + 0.3 - f.support) / 0.2) *
      clamp((f.ground - 0.3) / 0.15) *
      Math.max(
        clamp((0.035 - c.separation) / 0.02),
        clamp((f.ground - f.support) / 0.15),
      );
    const relief = Math.max(
      clamp((f.ground - t.ground) / 0.095),
      clamp((k.separation - c.separation) / 0.014),
    );
    const alternative =
      !g.tone || ["白", "灰", "黑"].includes(g.tone)
        ? 0
        : broad * blends * relief * clamp((t.support - 0.23) / 0.25);
    // An embroidered outer layer may be large while its true ground dye
    // is scattered. Trust a broad main robe underneath if it forms panels.
    const underneath = b.layer === "主衣" && g.layer === "外罩";
    const uncertain =
      clamp((0.92 - c.affinity) / 0.2) + clamp((0.11 - c.separation) / 0.035);
    const embroidery = underneath
      ? clamp(uncertain) *
        clamp((0.09 - f.field) / 0.045) *
        clamp((t.field - f.field) / 0.04) *
        clamp((t.ring - f.ring + 0.07) / 0.15) *
        clamp(p.frame.displayArea / 1500)
      : 0;
    const bigger = underneath
      ? clamp((size - 1) / 0.75) * clamp((t.ring - 0.7) / 0.16)
      : 0;
    // Take the strongest independent reason, never stack correlated
    // advantages such as "larger", "clearer" and "less embroidery".
    const reasons: [number, string][] = [
      [1.55 * alternative, "这件衣物更容易和周围画色分开"],
      [1.1 * embroidery, "外罩纹样密，这件的底料更连贯"],
      [0.29 * bigger, "这件主衣面积更大，白圈里底色更整齐"],
      [
        Math.max(0.56 * match, underneath ? 0.6 * clearer : 0),
        "这件衣料的实色更符合识别出的色系",
      ],
    ];
    const [advantage, basis] = reasons.sort((x, y) => y[0] - x[0])[0];
    t.rank = round(k.rank * (1 + advantage));
    if (advantage > 0) t.basis = basis;
  }
}

export function lead<T extends Textile>(swatches: T[]) {
  return swatches
    .filter((p) => usableDye(p) && !p.frame?.small)
    .sort(
      (a, b) => priority(b) - priority(a) || a.color.localeCompare(b.color),
    )[0];
}
export function arrange<T extends Textile & { folder: string; source: string }>(
  entries: T[],
) {
  if (!entries.some((p) => p.cloth)) return planDyes(entries);
  const groups = new Map<string, T[]>();
  for (const p of entries) {
    const group = groups.get(p.folder) ?? [];
    group.push(p);
    groups.set(p.folder, group);
  }
  return planDyes(
    [...groups.values()].flatMap((list) => {
      const pick = lead(list);
      return pick ? [pick] : [];
    }),
  );
}
export function polish(
  src: ImageData,
  scene: Parameters<typeof propose>[1],
  base: ReturnType<typeof propose>,
) {
  if (!base.swatches.length) return base;
  const image = painting(src, scene);
  const frames = base.frames.slice();
  const swatches = base.swatches.map((p) => {
    const pick = examine(image, p);
    if (pick.fabric && pick.frame) {
      frames[pick.frame.index] = pick.frame;
      pick.fabric.reasons = risks(pick);
    }
    return pick;
  });
  rankWithin(swatches);
  return { frames, swatches };
}
export function curate(...args: Parameters<typeof propose>) {
  return polish(args[0], args[1], propose(...args));
}
