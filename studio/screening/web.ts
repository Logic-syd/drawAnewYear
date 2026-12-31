// Final web-only pass, after garment selection and framing. Historical
// recogniser captures and the legacy selectors keep their original mixer.
import { curate as select, faithful, samplingPanels } from "./adapter.ts";
import { foldedSample } from "./sample.ts";
import type { Checked } from "./assess.ts";
import { examine, painting, type Textile } from "../fabric/texture.ts";
import { risks } from "../fabric/select.ts";
import { phoneProof, verifyColour, type Probe } from "./colour.ts";
import type { Garment } from "../garmentDyes.ts";
import type { Scene } from "../scene.ts";

export function checkWebPick(
  src: ImageData,
  p: Textile,
  scene: Scene,
  region: Garment,
  read: Probe,
) {
  const [x0, y0] = p.sample,
    i0 = x0 + y0 * src.width;
  let art: ReturnType<typeof painting> | undefined,
    mask: Int32Array | undefined;
  // Lazily create masks only on a flagged garment. Assign every *other*
  // garment a foreign id, even if it is worn by the same woman.
  function owns(x: number, y: number) {
    if (!mask) {
      const other = scene.regions
        .filter((_, i) => i !== p.garment?.index)
        .map((g) => ({ ...g, owner: 2 }));
      const panels = region.polygons.filter((poly) => {
        const owner = painting(src, {
          people: [],
          regions: [{ ...region, owner: 1, polygons: [poly] }],
        }).people;
        return owner[i0] === 1;
      });
      mask = painting(src, {
        people: [],
        regions: [{ ...region, owner: 1, polygons: panels }, ...other],
      }).people;
    }
    return mask[x + y * src.width] === 1;
  }
  return verifyColour(src, p, read, owns, (trial, recipe) => {
    if ("screening" in region && !faithful(region as Checked, trial.color))
      return;
    if (!trial.fabric || !trial.cloth) return trial;
    // Re-measure rather than copying the old spot's evidence. Reject a
    // second automatic relocation; it hasn't been checked on the screens.
    const folds = (region as Checked).screening?.folds;
    art ??= painting(src, scene);
    const measured = folds
      ? foldedSample(art, trial, folds, undefined, recipe)
      : examine(art, trial);
    if (!measured) return;
    const fabric = measured.fabric;
    if (!fabric || risks(measured).length) return;
    fabric.rank = trial.fabric.rank;
    fabric.original = trial.fabric.original ?? {
      sample: [p.sample[0], p.sample[1]],
      color: p.color,
    };
    fabric.basis = "改取同一片衣料上更接近题色的位置";
    return {
      ...measured,
      fabric,
      cloth: {
        ...(measured.cloth ?? trial.cloth),
        patch: fabric.core,
        breadth: fabric.ring,
      },
    };
  });
}

export function curate(...args: Parameters<typeof select>) {
  const [src, scene] = args;
  const plan = select(...args);
  const garments = scene.regions as Checked[];
  const swatches = plan.swatches.map((p) => {
    const index = p.garment!.index;
    const region = samplingPanels(garments[index], garments);
    const pick = checkWebPick(
      src,
      p,
      scene,
      region,
      phoneProof(src, p.frame!.focus),
    );
    plan.frames[index] = pick.frame!;
    return pick;
  });
  return { ...plan, swatches };
}
