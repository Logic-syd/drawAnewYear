// Entry points for the 1.2 worker. The legacy 0.9–1.1 workers remain
// reproducible. The optional lower-garment check has its own receipt.
import { clothing as recognize } from "../clothing.ts";
import { garmentDyes as dyes } from "../garmentDyes.ts";
import {
  curate as select,
  lead,
  rankWithin,
  recommended,
} from "../fabric/select.ts";
import { painting, type Textile } from "../fabric/texture.ts";
import { lab } from "../../src/core.ts";
import { assess, type Checked } from "./assess.ts";
import { inspectRoles } from "./groupRoles.ts";
import { inspectLower } from "./lower.ts";
import { applyDecisions } from "./decision.ts";
import { midtone } from "./folds.ts";
import { foldedSample, clearerSample } from "./sample.ts";
import { markerPreference } from "./placement.ts";

export async function clothing(...args: Parameters<typeof recognize>) {
  const view = await recognize(...args);
  let scene = { people: view.people, regions: view.garments };
  let checks = assess(args[3], scene);
  const review = await inspectRoles(
    args[0],
    args[1],
    scene,
    !!view.verification,
    checks,
  );
  if (review) {
    scene = review.scene;
    checks = assess(args[3], scene);
  }
  await inspectLower(args[0], args[1], scene, checks);
  const garments = applyDecisions(scene, checks);
  const kept = garments.filter((g) => !g.excluded);
  // The optional old mask export must not reintroduce a child or a
  // rejected painting through the generic colour-patch fallback.
  let patches: typeof view.patches = [];
  if (kept.length && view.patches.length) {
    const masks = kept.map((g) => ({
      g,
      mask: painting(args[2], { ...scene, regions: [g] }).people,
    }));
    patches = view.patches.filter((p) => {
      return masks.some(({ g, mask }) => {
        if (!matchesTone(g, p.tone)) return false;
        let n = 0;
        for (const i of p.points) if (mask[i] === g.owner) n++;
        return n >= p.points.length * 0.5;
      });
    });
    // A SAM refinement, when present, belongs only to its original seed.
    if (view.detail) patches = patches.filter((p) => p === view.patches[0]);
  }
  return {
    ...view,
    people: scene.people,
    verification: review?.verification ?? view.verification,
    garments,
    patches,
  };
}
function approved(garments: Checked[]) {
  return (
    garments.some((g) => !g.excluded) &&
    garments.every(
      (g) =>
        g.screening &&
        (g.excluded
          ? !!g.screening.reason
          : !g.screening.reason && !!g.screening.metrics),
    )
  );
}
export function garmentDyes(src: ImageData, regions: Checked[]) {
  if (!approved(regions)) return [];
  return dyes(src, regions);
}

// A solver can settle on a shadow or border despite a good colour in the
// input. Never export such a fallback, even among secondary candidates.
export function faithful(g: Checked, color: string) {
  return matchesTone(g, lab(color));
}
// Compare substantial layers on the same woman only. An outer layer gets
// a large area bonus in the generic selector, even when the two visible
// sleeves beneath it provide much clearer evidence of the underlying dye.
export function preferReadable(items: Textile[]) {
  const first = lead(items);
  if (!first?.fabric || !first.garment || !first.frame) return;
  const a = first.garment,
    f = first.fabric;
  if (a.layer !== "外罩") return;
  for (const p of items) {
    const b = p.garment,
      t = p.fabric;
    if (
      !b ||
      !t ||
      !p.frame ||
      p === first ||
      b.owner !== a.owner ||
      !recommended(p)
    )
      continue;
    const screened: Partial<Pick<Checked, "screening">> & typeof b = b;
    const inside =
      b.layer === "内搭" ||
      (b.layer === "主衣" && screened.screening?.flanked === true);
    let basis = "";
    if (
      b.label === "长裙" &&
      a.label === "围裙" &&
      b.pixels >= a.pixels &&
      t.rank >= 0.88 * f.rank &&
      t.field >= 0.8 * f.field &&
      t.ring >= 0.5
    )
      basis = "长裙和围裙都清楚，先取面积更大的长裙";
    if (
      ["上衣", "衣袖"].includes(b.label) &&
      b.layer !== "外罩" &&
      b.pixels >= 0.4 * a.pixels &&
      p.frame.displayArea >= (2 * first.frame.displayArea) / 3 &&
      // Compare usable cloth in the final phone view as well as the
      // full image. One patterned overcoat should not win solely because
      // its coarse outline covers the area between the sleeves.
      (b.pixels * t.field >= a.pixels * f.field ||
        (inside &&
          p.frame.displayArea * t.field >=
            first.frame.displayArea * f.field)) &&
      t.ring >= 0.75 &&
      t.ring >= f.ring + 0.18 &&
      (t.field >= f.field + 0.12 ||
        (inside && t.field >= f.field && t.ring >= f.ring + 0.3)) &&
      t.field >= 0.3
    )
      basis =
        b.label === "衣袖"
          ? "两边宽袖颜色一致，比外罩底色更清楚"
          : "外罩有花纹，里面的上衣底色更清楚";
    if (basis) {
      t.basis = basis;
      t.rank = Math.max(t.rank, f.rank + 1);
    }
  }
}
function matchesTone(g: Checked, [l, a, b]: number[]) {
  const m = g.screening?.metrics;
  if (g.excluded || g.screening?.reason || !m) return false;
  if (g.screening.folds) return midtone([l, a, b], g.screening.folds);
  const c = Math.hypot(a, b);
  return (
    l >= 0.34 &&
    (l >= 0.405 || c >= 0.04) &&
    c >= 0.02 &&
    Math.hypot(0.25 * (l - m.light), a - m.toneA, b - m.toneB) <= 0.06 &&
    a * m.toneA + b * m.toneB > 0
  );
}

// A long jacket can hide all but the sleeves and a separate strip below
// the waist. Even a matching hem may look like a different skirt. Prefer
// the two unmistakable upper panels for sampling only. Keep the original
// frame, garment identity, area calculation and complete source outline.
export function samplingPanels(g: Checked, garments: Checked[]) {
  if (!g.excluded && g.screening.panels)
    return { ...g, polygons: g.screening.panels.map((i) => g.polygons[i]) };
  if (
    g.excluded ||
    g.screening.folds ||
    !g.wearer ||
    !["上衣", "外衣", "外袍"].includes(g.label) ||
    g.polygons.length < 3 ||
    g.layer === "外罩" ||
    !garments.some((q) => q !== g && q.owner === g.owner && q.layer === "外罩")
  )
    return g;
  const panels = g.polygons
    .map((poly) => {
      const xs = poly.map(([x]) => x),
        ys = poly.map(([, y]) => y);
      return {
        poly,
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
      };
    })
    .sort((a, b) => a.top - b.top);
  const start = panels[0].top;
  const height = Math.max(...panels.map((p) => p.bottom)) - start;
  const face = g.wearer.face[0];
  if (height <= 0) return g;
  for (let k = 2; k < panels.length; k++) {
    const upper = panels.slice(0, k);
    const last = Math.max(...upper.map((p) => p.bottom));
    if (
      panels[k].top - last < 0.15 * height ||
      panels[k].top < start + 0.7 * height
    )
      continue;
    const broad = upper.filter((p) => p.bottom - p.top >= 0.3 * height);
    if (
      broad.some(
        (a) =>
          (a.left + a.right) / 2 < face &&
          broad.some(
            (b) =>
              (b.left + b.right) / 2 > face &&
              a.right < b.left &&
              Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top),
          ),
      )
    )
      return { ...g, polygons: upper.map((p) => p.poly) };
  }
  return g;
}

// Move a marker only when the replacement independently passes the pixel,
// ownership, phone-circle and recipe checks. No change of garment or rank.
export function placeMarker(
  src: ImageData,
  image: () => ReturnType<typeof painting>,
  p: Textile,
  region: Checked,
) {
  const { garment, fabric } = p;
  if (
    !garment ||
    !fabric ||
    !p.cloth ||
    garment.owner !== region.owner ||
    garment.label !== region.label
  )
    return p;
  const prefer = markerPreference(src, p, region);
  if (!prefer) return p;
  // Respect any restricted sampling panels even after restoring the full
  // outline for display. A covered panel is not an alternate sampling site.
  const limited = { ...p, garment: { ...garment, polygons: region.polygons } };
  const art = image();
  const location: typeof prefer = (x, y, v) => {
    const bonus = prefer(x, y, v);
    return bonus !== undefined && matchesTone(region, v) ? bonus : undefined;
  };
  const candidate = region.screening.folds
    ? foldedSample(art, limited, region.screening.folds, prefer)
    : clearerSample(art, limited, undefined, location);
  if (
    !candidate?.fabric ||
    !candidate.frame ||
    !candidate.cloth ||
    !faithful(region, candidate.color) ||
    candidate.fabric.reasons.some((reason) => !fabric.reasons.includes(reason))
  )
    return p;
  candidate.garment = garment;
  candidate.fabric.original = fabric.original ?? {
    sample: [p.sample[0], p.sample[1]],
    color: p.color,
  };
  candidate.fabric.rank = fabric.rank;
  candidate.cloth.rank = p.cloth.rank;
  if (fabric.basis) candidate.fabric.basis = fabric.basis;
  return candidate;
}

export function curate(...args: Parameters<typeof select>) {
  const [src, scene, framesIn, folder] = args;
  const garments = scene.regions as Checked[];
  if (!approved(garments)) throw Error("没有经过筛选的衣物");
  const regions = garments.map((g) => samplingPanels(g, garments));
  const { frames, swatches } = select(
    src,
    { ...scene, regions },
    framesIn,
    folder,
  );
  let art: ReturnType<typeof painting> | undefined;
  const kept = swatches.flatMap<Textile>((p: Textile) => {
    if (!p.garment) return [];
    const g = garments[p.garment.index];
    const upper = regions[p.garment.index] !== g;
    const folds = g.screening.folds;
    let sample: Textile | undefined = p;
    if (folds) sample = foldedSample((art ??= painting(src, scene)), p, folds);
    else if (p.fabric && (upper || p.fabric.reasons.length)) {
      sample = clearerSample((art ??= painting(src, scene)), p) ?? p;
    }
    // The highest-ranked point of an otherwise blue robe may be inside
    // an ink-dark fold. Re-centre on measured dye only when it is this
    // same garment, with the same tint and a clean, usable first spot.
    const dye = g.screening.metrics;
    if (
      !folds &&
      dye &&
      sample?.fabric &&
      !sample.fabric.reasons.length &&
      !faithful(g, sample.color)
    ) {
      const [l, a, b] = lab(sample.color);
      if (
        l < dye.light &&
        Math.hypot(a - dye.toneA, b - dye.toneB) <= 0.02 &&
        (l < 0.34 || (l < 0.405 && Math.hypot(a, b) < 0.04))
      ) {
        sample = clearerSample((art ??= painting(src, scene)), sample, dye);
        if (sample?.fabric)
          sample.fabric.basis = "最初的点落在暗褶里，改取同一件衣物的底色";
      }
    }
    if (!sample?.frame || !faithful(g, sample.color)) return [];
    if (upper && sample.garment) sample.garment.polygons = g.polygons;
    frames[p.garment.index] = sample.frame;
    return [sample];
  });
  if (art) {
    rankWithin(kept);
    for (const p of kept) {
      if (
        p.fabric &&
        p.garment &&
        regions[p.garment.index] !== garments[p.garment.index]
      )
        p.fabric.basis = garments[p.garment.index].screening.panels
          ? "两袖底色互相印证，避开领巾和袖口"
          : "长衣遮住腰间，取两侧宽袖上清楚的底色";
      else if (
        p.fabric &&
        p.garment &&
        garments[p.garment.index].screening.folds
      )
        p.fabric.basis ??= "衣褶有深浅，几处都能认出同一种底色";
    }
  }
  preferReadable(kept);
  for (const [i, p] of kept.entries()) {
    const index = p.garment!.index;
    const adjusted = placeMarker(
      src,
      () => (art ??= painting(src, scene)),
      p,
      regions[index],
    );
    kept[i] = adjusted;
    frames[index] = adjusted.frame!;
  }
  const present = new Set(kept.map((p) => p.garment!.index));
  for (const frame of frames) {
    if (present.has(frame.index)) continue;
    delete frame.localSample;
    delete frame.file;
    delete frame.margin;
    if (garments[frame.index].excluded) frame.prompt = "";
    else if (!frame.warning) frame.warning = "没找到能代表整件衣料的可用原色";
  }
  return { frames, swatches: kept };
}
