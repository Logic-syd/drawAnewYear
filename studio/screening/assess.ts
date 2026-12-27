// Input: the original, unmarked image and linked visual observations only.
// No sample point, solution, title, reference polygons or other pictures.
import { propose } from "../framing/propose.mjs";
import { phoneBox } from "../autoFrame.ts";
import { painting } from "../fabric/texture.ts";
import { foldedDye, sameHue, type Folds } from "./folds.ts";
import type { Scene } from "../scene.ts";
import type { Garment } from "../garmentDyes.ts";

type Metrics = {
  light: number;
  chroma: number;
  background: number;
  original: number;
  visible: number;
  display: number;
  share: number;
  base: number;
  calm: number;
  rival: number;
  toneA: number;
  toneB: number;
};
type Upper = Required<Pick<Garment, "polygons" | "anchors">>;
export type Decision = {
  reason: string;
  metrics?: Metrics;
  folds?: Folds;
  upper?: Upper;
  panels?: number[];
  flanked?: true;
  contrast?: { inside: number; opposite: number; muted: number };
  construction?: import("./lower.ts").Construction;
};
export type Checked = Garment & { screening: Decision };
export const rejection = {
  dark: "衣料接近黑色",
  pale: "衣料接近灰白，色相不明显",
  busy: "花纹和衣色混在一起，难认出主色",
  ground: "衣色和背景太接近",
  small: "手机上看得清的衣料太少",
  separated: "同色衣片相隔太远，无法确认是同一件上衣",
  trim: "只剩配饰或小块衣边",
  none: "没有适合本主题的衣物",
};

// A reclining figure may wear a jacket and trousers of the same colour.
// If the reported "top" spans the body sideways and a substantial panel
// is isolated far from the head, do not label it from hue alone. A pair
// of sleeves straddling a centred face is not evidence for this conflict.
function separatedTop(src: ImageData, g: Garment): Upper | null | undefined {
  if (
    !g.wearer ||
    g.polygons.length < 2 ||
    !["上衣", "外衣", "外袍", "马甲"].includes(g.label)
  )
    return;
  const spans = g.polygons
    .map((poly) => {
      const xs = poly.map((p) => p[0]);
      return [Math.min(...xs), Math.max(...xs)];
    })
    .sort((a, b) => a[0] - b[0]);
  const ys = g.polygons.flat().map((p) => p[1]);
  const left = spans[0][0],
    right = Math.max(...spans.map((s) => s[1]));
  const w = right - left,
    h = Math.max(...ys) - Math.min(...ys);
  const [face, faceY] = g.wearer.face;
  if (
    w * src.width < 2 * h * src.height ||
    Math.abs(face - (left + right) / 2) < w / 4
  )
    return;
  let end = spans[0][1];
  for (const [a, b] of spans.slice(1)) {
    if (
      a - end > w / 10 &&
      Math.min(right - a, end - left) >= w / 5 &&
      Math.abs((a + end) / 2 - face) >= w / 4
    ) {
      // Never infer that the far end is a skirt or trousers. The upper
      // part can stand on its own only when the vision model supplied
      // a cloth anchor on EACH side of the face at shoulder height.
      const cut = (a + end) / 2;
      const near = (x: number) => x < cut === face < cut;
      const polygons = g.polygons.filter((p) => p.every(([x]) => near(x)));
      const shoulder = (g.anchors || []).filter(
        ([x, y]) => near(x) && y >= faceY && y - faceY <= h,
      );
      if (
        polygons.length < 2 ||
        !shoulder.some(([x]) => x < face) ||
        !shoulder.some(([x]) => x > face)
      )
        return null;
      return { polygons, anchors: shoulder };
    }
    end = Math.max(end, b);
  }
  return;
}

// A model may name a sleeveless overcoat and the two visible sleeves of
// the layer underneath. Keep this description, and require independent
// visible support on BOTH sleeves. A lone cuff or detached trim cannot
// borrow area or colour from the other side.
function pairedSleeves(
  src: ImageData,
  g: Garment,
  scene: Scene,
  owners: Int32Array,
  mask: Uint8Array,
  view: { wide: number; high: number },
  requireAnchor = false,
): number[] | undefined {
  // The same exposed top under a sleeveless coat is sometimes called
  // 主衣 and sometimes 内搭. For the former require two anchored sleeves
  // and a real strip of the wearer's coat between them on shared rows.
  const main = g.layer === "主衣" && (g.label === "上衣" || g.label === "衣袖");
  if ((!main && g.layer !== "内搭") || g.polygons.length < 2) return;
  const coats = scene.regions.filter(
    (other) =>
      !other.excluded && other.owner === g.owner && other.layer === "外罩",
  );
  if (!coats.length) return;
  const cover = main
    ? painting(src, { regions: coats, people: [] }).people
    : undefined;
  const panels: { index: number; left: Int32Array; right: Int32Array }[] = [];
  for (const [index, poly] of g.polygons.entries()) {
    const outline = painting(src, {
      regions: [{ ...g, polygons: [poly] }],
      people: [],
    }).people;
    if (
      (main || requireAnchor) &&
      !g.anchors?.some(([x, y]) => {
        const u = Math.floor((x * side) / 1000),
          v = Math.floor((y * side) / 1000);
        if (u < 0 || v < 0 || u >= side || v >= side) return false;
        const i = v * side + u;
        return outline[i] === g.owner && owners[i] === g.owner;
      })
    )
      continue;
    const left = new Int32Array(side).fill(side),
      right = new Int32Array(side).fill(-1);
    let size = 0,
      votes = 0;
    for (let i = 0; i < outline.length; i++) {
      if (outline[i] !== g.owner || owners[i] !== g.owner) continue;
      const x = i % side,
        y = (i - x) / side;
      left[y] = Math.min(left[y], x);
      right[y] = Math.max(right[y], x);
      size++;
      if (mask[i] === 1) votes++;
    }
    const area = size / side ** 2;
    if (
      area < 0.004 ||
      votes < size * 0.5 ||
      area * view.wide * view.high < marker
    )
      continue;
    panels.push({ index, left, right });
  }
  // With folded arms, two sleeve bounding boxes can overlap even when
  // the cloth is clearly separated. Compare scan lines through both.
  const pair = panels.some((a) =>
    panels.some((b) => {
      if (a === b) return false;
      let together = 0,
        apart = 0,
        flank = 0;
      for (let y = 0; y < side; y++) {
        if (a.right[y] < 0 || b.right[y] < 0) continue;
        together++;
        if (a.right[y] >= b.left[y]) continue;
        apart++;
        if (cover) {
          let continuous = 0;
          for (let x = a.right[y] + 1; x < b.left[y]; x++) {
            const i = x + y * side;
            continuous =
              cover[i] === g.owner && owners[i] === g.owner
                ? continuous + 1
                : 0;
            if (continuous >= 3) {
              flank++;
              break;
            }
          }
        }
      }
      return (
        together >= 2 &&
        apart >= 0.8 * together &&
        (!cover || (flank >= 2 && flank >= 0.2 * together))
      );
    }),
  );
  return pair ? panels.map((p) => p.index) : undefined;
}

// Compare visible fabric in the actual game aspect ratio. Only estimate the
// size here. No question, chosen colour, crop or recipe is made at this step.
function display(src: ImageData, g: Garment, scene: Scene) {
  // Do not let integer crop padding at a different scan resolution
  // change the footprint of the same robe on a phone.
  const scale = 1440 / Math.max(src.width, src.height);
  const width = Math.max(1, Math.round(scale * src.width)),
    height = Math.max(1, Math.round(scale * src.height));
  const [, , w, h] = propose({
    size: [width, height],
    polygons: g.polygons,
    face: g.wearer!.face,
    faces: scene.people.map((p) => p.face),
  });
  const zoom = Math.min(phoneBox.width / w, phoneBox.height / h);
  return {
    wide: zoom * width,
    high: zoom * height,
    ratio: (width * height) / (w * h),
  };
}

const side = 300;
const marker = Math.PI * 9.5 ** 2;
const minChroma = 0.025;
const weight = (distanceSquared: number) =>
  1 / (1 + (distanceSquared / 0.042 ** 2) ** 2);
const round = (v: number) => Math.round(v * 10000) / 10000;
// Find a common colour of the garment, without making an answer.
// Three channel medians can invent a gray between blue fabric and gold trim.
// Local density instead gives preference to colours repeated across the cloth.
function dominant(values: number[][]) {
  const cells = new Map<string, { n: number; total: number[] }>();
  for (const v of values) {
    const key = v
      .map((t, i) => Math.round(t / (i === 0 ? 0.08 : 0.022)))
      .join(",");
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { n: 0, total: [0, 0, 0] }));
    c.n++;
    for (let i = 0; i < 3; i++) c.total[i] += v[i];
  }
  let best = values[0],
    mass = -1;
  for (const { n, total } of [...cells.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 12)) {
    const [l, a, b] = total.map((t) => t / n);
    let m = 0;
    for (const [x, y, z] of values) {
      const d = (0.25 * (x - l)) ** 2 + (y - a) ** 2 + (z - b) ** 2;
      m += weight(d);
    }
    if (m > mass) {
      best = [l, a, b];
      mass = m;
    }
  }
  // Two adjacent histogram bins can split a pale blue or green. A small
  // shift of the outline then changes which side of the bin edge wins.
  // Refine a seemingly neutral mode only if a majority of the cloth
  // itself clears the chroma threshold in this same direction.
  const [l, a, b] = best,
    c = Math.hypot(a, b);
  if (l >= 0.405 && c > 0 && c < minChroma) {
    let votes = 0;
    const center = [0, 0, 0];
    for (const [x, y, z] of values) {
      const d = (0.25 * (x - l)) ** 2 + (y - a) ** 2 + (z - b) ** 2;
      if (d < 0.05 ** 2 && y * a + z * b >= minChroma * c) votes++;
      const k = weight(d);
      center[0] += k * x;
      center[1] += k * y;
      center[2] += k * z;
    }
    if (votes > values.length / 2) return center.map((v) => v / mass);
  }
  return best;
}
// The same normalised grid as the framing stage. Read actual pixels,
// never a generated patch or the colours of an annotated preview.
function grid(src: ImageData) {
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const u = Math.floor(((x + 0.5) * src.width) / side),
        v = Math.floor(((y + 0.5) * src.height) / side);
      const start = (u + v * src.width) * 4;
      const dest = (x + y * side) * 4;
      for (let c = 0; c < 4; c++) data[dest + c] = src.data[start + c];
    }
  return { width: side, height: side, data, colorSpace: "srgb" } as ImageData;
}
// A count of quiet centres erodes thin boundaries of an otherwise solid
// panel. On a borderline piece check a real marker footprint instead. Never
// fill holes in the mask or borrow another person's fabric. No centre or
// sample is passed to the colour picker.
function fitsMarker(
  own: number[],
  mask: Uint8Array,
  { wide, high }: { wide: number; high: number },
) {
  // Match the visible inner disk in fabric/texture.ts. The white border
  // is part of the footprint above, but is not a visible dye sample.
  const radius = 7;
  const rx = (radius * side) / wide,
    ry = (radius * side) / high;
  const disk: number[] = [];
  for (let dy = -Math.floor(ry); dy <= ry; dy++)
    for (let dx = -Math.floor(rx); dx <= rx; dx++)
      if ((dx / rx) ** 2 + (dy / ry) ** 2 <= 1) disk.push(dy * side + dx);
  if (disk.length < 16) return false;
  const limit = Math.floor(disk.length * 0.1);
  for (const i of own) {
    if (mask[i] !== 1) continue;
    const x = i % side,
      y = (i - x) / side;
    if (x < rx || x + rx >= side || y < ry || y + ry >= side) continue;
    let misses = 0;
    for (const offset of disk)
      if (mask[i + offset] !== 1 && ++misses > limit) break;
    if (misses <= limit) return true;
  }
  return false;
}
function reason(m: Metrics, tone: string | undefined, fits: () => boolean) {
  if (m.light < 0.34 || (m.chroma < 0.04 && m.light < 0.405))
    return rejection.dark;
  // A large plain panel can survive contrasting cuffs and a patterned hem.
  const panel =
    m.chroma >= 0.04 && m.calm >= 0.22 && m.calm * m.visible >= 0.05;
  if (m.calm < 0.18 || m.base < (panel ? 0.35 : 0.5) || m.rival >= m.calm * 0.5)
    return rejection.busy;
  if (
    m.chroma < minChroma ||
    (["黑", "白", "灰"].includes(tone || "") && m.chroma < 0.052)
  )
    return rejection.pale;
  return visible(m, fits);
}
function visible(m: Metrics, fits?: () => boolean) {
  // A muted secondary layer needs a clearer separation from the setting.
  // A full pale-blue robe can still read as blue on an aged silk ground.
  if (
    m.background > 0.4 ||
    // At low chroma, a colour shared with the setting must still have
    // broad support across the fabric. A plain pale robe can pass.
    (m.chroma * Math.sqrt(m.base) < 0.03 && m.background >= 0.2) ||
    (m.chroma < 0.05 && m.share < 0.4 && m.background >= 0.25)
  )
    return rejection.ground;
  // Check the garment against the unzoomed painting too. As in the
  // clothing patch stage, 0.8% is the minimum, counting folds and trim.
  // For a saturated fabric, require two phone marker areas in the
  // cloth and either one in its quiet interior or a verified clean disk.
  const distinct =
    m.chroma >= 0.08 &&
    m.calm >= 0.24 &&
    m.base >= 0.7 &&
    m.rival < 0.03 &&
    m.background < 0.1 &&
    m.display >= 2 * marker &&
    m.visible * m.base >= 0.03 &&
    (m.display * m.calm >= marker || fits?.());
  if (
    m.original < 0.008 ||
    (!distinct && (m.display * m.base < 720 || m.visible * m.base < 0.04)) ||
    m.share < 0.24
  )
    return rejection.small;
  return "";
}
// A shirt may be drawn as two sleeves plus a cuff, scarf or vest panel.
// Use only the principal panels that have their own visual anchors. They
// must jointly cover most of the *whole* garment. Count the rest against
// them for area and check the measured dye on each sleeve independently.
function sleeveDye(
  small: ImageData,
  scene: Scene,
  g: Garment,
  art: ReturnType<typeof painting>,
  mask: Uint8Array,
  view: { wide: number; high: number },
  own: number[],
  size: number,
  metrics: Metrics,
): Decision | undefined {
  const panels = pairedSleeves(small, g, scene, art.people, mask, view, true);
  // Two panels alone can straddle a hue boundary just as easily as two
  // sleeves accompanied by an isolated cuff. In both cases each panel
  // must pass the same independent width, anchor and dye checks.
  if (!panels) return;
  const layer = { ...g, polygons: panels.map((i) => g.polygons[i]) };
  const outline = painting(small, { regions: [layer], people: [] }).people;
  const both = own.filter((i) => outline[i] === g.owner);
  const ratio = both.length / size;
  if (
    ratio < 2 / 3 ||
    metrics.share * ratio < 0.24 ||
    metrics.original * ratio < 0.008
  )
    return;
  const dye = foldedDye(art, both, both.length, g.tone, view, "paper", true);
  if (!dye || dye.background >= 0.25) return;
  const folds = { ...dye, base: round(dye.base * ratio) };
  if (visible({ ...metrics, ...folds })) return;
  const measured = new Uint8Array(mask.length);
  for (const i of both) {
    const v = art.value(i);
    if (
      v[0] >= 0.34 &&
      v[0] <= 0.91 &&
      Math.hypot(v[1], v[2]) >= 0.025 &&
      sameHue(v, dye.hue)
    )
      measured[i] = 1;
  }
  if (
    pairedSleeves(small, layer, scene, art.people, measured, view, true)
      ?.length !== panels.length
  )
    return;
  return { reason: "", metrics, folds, panels };
}

// Measuring a pale swatch against a broadly neutral backdrop can
// over-count "matching" paper. Check the direction in OKLab a,b before
// allowing the ordinary lightness comparison. A dark patch of the same
// colour as the paper, or a few coloured threads, provide no such evidence.
export function opposedTint(
  cloth: number[][],
  background: number[][],
  a: number,
  b: number,
) {
  const c = Math.hypot(a, b);
  if (c < minChroma || !cloth.length || background.length < 64) return;
  const projection = ([, u, v]: number[]) => (u * a + v * b) / c;
  let same = 0,
    opposite = 0;
  for (const v of cloth) {
    const value = projection(v);
    if (value >= minChroma && value >= 0.9 * Math.hypot(v[1], v[2])) same++;
  }
  if (same < cloth.length / 2) return;
  for (const v of background) if (projection(v) <= -0.015) opposite++;
  if (opposite < background.length / 2) return;
  return {
    inside: round(same / cloth.length),
    opposite: round(opposite / background.length),
  };
}

export function assess(src: ImageData, scene: Scene): Decision[] {
  const small = grid(src),
    art = painting(small, scene);
  const wardrobe = new Map<number, number>();
  const regions = scene.regions.map((g) => {
    const counts: number[] = [];
    if (
      g.owner &&
      !g.excluded &&
      g.wearer?.id === g.owner &&
      g.wearer.kind === "女子" &&
      !g.wearer.disputed
    ) {
      const mask = painting(small, { regions: [g], people: [] }).people;
      for (let i = 0; i < mask.length; i++)
        if (mask[i] === g.owner) counts.push(i);
      wardrobe.set(g.owner, (wardrobe.get(g.owner) ?? 0) + counts.length);
    }
    return counts;
  });
  return scene.regions.map((raw, index) => {
    let ids = regions[index];
    if (
      raw.excluded ||
      !raw.owner ||
      raw.owner !== raw.wearer?.id ||
      raw.wearer.kind !== "女子" ||
      raw.wearer.disputed
    )
      return { reason: raw.excluded || rejection.none };
    if (!ids.length) return { reason: rejection.small };
    if (["衣领", "腰带", "裙摆", "披帛"].includes(raw.label))
      return { reason: rejection.trim };
    const upper = separatedTop(src, raw);
    const g = upper ? { ...raw, ...upper, label: "上衣" } : raw;
    if (upper) {
      const area = painting(small, { regions: [g], people: [] }).people;
      ids = ids.filter((i) => area[i] === g.owner);
      if (!ids.length) return { reason: rejection.separated };
    }
    const view = display(src, g, scene);
    const own = ids.filter((i) => art.people[i] === g.owner);
    if (!own.length) return { reason: rejection.small };
    const [light, a, b] = dominant(own.map((i) => art.value(i)));
    const chroma = Math.hypot(a, b);
    const same = ([l, x, y]: number[], brightness = 0.25) =>
      Math.hypot(brightness * (l - light), x - a, y - b) < 0.05;
    const mask = new Uint8Array(side * side);
    let mass = 0;
    for (const i of own) {
      const v = art.value(i);
      if (same(v)) {
        mask[i] = 1;
        mass++;
        continue;
      }
      const [l, x, y] = v,
        c = Math.hypot(x, y);
      if (l > 0.34 && c > 0.04 && x * a + y * b < 0.7 * c * chroma) mask[i] = 2;
    }
    // Keep geometric evidence even when the ordinary colour check
    // passes. Restricting the sample to rescued panels is a different
    // decision and should never be required to rank a clear upper layer.
    const sleeves =
      g.label === "衣袖" || (g.layer === "主衣" && g.label === "上衣")
        ? pairedSleeves(small, g, scene, art.people, mask, view)
        : undefined;
    if (g.label === "衣袖" && !sleeves) return { reason: rejection.trim };
    const placement =
      sleeves && g.layer === "主衣" ? { flanked: true as const } : {};
    const dx = Math.max(1, Math.round((side * 3.5) / view.wide)),
      dy = Math.max(1, Math.round((side * 3.5) / view.high));
    let calm = 0,
      rival = 0;
    for (const i of own) {
      if (!mask[i]) continue;
      const x = i % side,
        y = (i - x) / side;
      if (x < dx || x + dx >= side || y < dy || y + dy >= side) continue;
      let support = 0;
      for (let row = i - dy * side; row <= i + dy * side; row += dy * side)
        for (let j = row - dx; j <= row + dx; j += dx)
          if (mask[j] === mask[i]) support++;
      if (support >= 7) {
        if (mask[i] === 1) calm++;
        else rival++;
      }
    }
    const coverage = ids.length / side ** 2;
    // Near-neutral garments can be a darker version of the same aged
    // paper. Discount the lightness contrast when comparing their tint
    // to the setting. Shaded folds receive their own independent check.
    const base = round(mass / ids.length);
    const brightness = round(chroma) * Math.sqrt(base) < 0.03 ? 0.125 : 0.25;
    const metrics: Metrics = {
      light: round(light),
      chroma: round(chroma),
      toneA: round(a),
      toneB: round(b),
      original: round(own.length / side ** 2),
      visible: round(coverage * view.ratio),
      display: round(coverage * view.wide * view.high),
      share: round((coverage * side ** 2) / wardrobe.get(raw.owner)!),
      base,
      calm: round(calm / ids.length),
      rival: round(rival / ids.length),
      background: round(
        art.sky.filter((q) => same(q.v, brightness)).length /
          (art.sky.length || 1),
      ),
    };
    if (upper === null) return { reason: rejection.separated, metrics };
    const fits = () => fitsMarker(own, mask, view);
    const why = reason(metrics, g.tone, fits);
    if (upper) {
      // A split must be independently legible. Both predicted near
      // anchors need a measured patch of the clothing's dominant tint.
      const anchors = upper.anchors.filter(([x, y]) => {
        const u = Math.floor((x * side) / 1000),
          v = Math.floor((y * side) / 1000);
        return (
          u >= 0 && u < side && v >= 0 && v < side && mask[v * side + u] === 1
        );
      });
      const face = raw.wearer.face[0];
      // Keep the normal original-image and phone-area floors. At the
      // saturated-panel visibility limit (3%), require a clean disk
      // plus two measured anchors instead of a single broad panel.
      const clear =
        metrics.original >= 0.008 &&
        metrics.share >= 0.24 &&
        metrics.chroma >= 0.08 &&
        metrics.background < 0.1 &&
        metrics.rival < 0.03 &&
        metrics.calm >= 0.22 &&
        metrics.base >= 0.5 &&
        metrics.visible * metrics.base >= 0.03 &&
        metrics.display * metrics.base >= 720 &&
        anchors.some(([x]) => x < face) &&
        anchors.some(([x]) => x > face) &&
        fits();
      if (!clear || (why && why !== rejection.small))
        return { reason: rejection.separated, metrics };
      return { reason: "", metrics, upper: { ...upper, anchors } };
    }
    if (
      why === rejection.ground &&
      brightness < 0.25 &&
      metrics.background <= 0.4 &&
      metrics.calm >= 0.35 &&
      metrics.share >= 0.4 &&
      metrics.base >= 0.6 &&
      metrics.rival < 0.05
    ) {
      const sky = art.sky.map((q) => q.v);
      const tint = opposedTint(
        own.map((i) => art.value(i)),
        sky,
        a,
        b,
      );
      if (tint) {
        const normal = {
          ...metrics,
          background: round(
            sky.filter((v) => same(v, 0.25)).length / sky.length,
          ),
        };
        if (!reason(normal, g.tone, fits))
          return {
            reason: "",
            ...placement,
            metrics: normal,
            contrast: { ...tint, muted: metrics.background },
          };
      }
    }
    // A broad pale highlight can also resemble the silk ground. Recheck
    // those light, weakly tinted modes against the coloured folds. Still
    // compare the repeated hue to the background and apply all size limits.
    const highlight =
      (why === rejection.ground || why === rejection.pale) &&
      metrics.light >= 0.6 &&
      metrics.chroma < 0.04;
    if (why === rejection.busy || highlight) {
      const folds = foldedDye(art, own, ids.length, g.tone, view);
      if (folds)
        return {
          reason: visible({ ...metrics, ...folds }),
          metrics,
          folds,
          ...placement,
        };
    }
    // Revisit two specific visual ambiguities. A shadow or a paper-like
    // highlight can be the most frequent individual colour even when the
    // recurring dye is quite distinct across the folds.
    // A shadow can also pass the ordinary colour check. Prefer a
    // repeated midtone to that shadow when the whole piece shows
    // pronounced folds and low chroma.
    // Low-chroma creases can resemble the background even when the
    // midtone does not. Re-measure only broad, calm, shaded material.
    // The full foreground/background test runs again on that dye.
    const soft =
      metrics.chroma < 0.04 &&
      (!why ||
        (why === rejection.ground &&
          metrics.base >= 0.5 &&
          metrics.calm >= 0.18 &&
          metrics.background <= 0.4));
    const shade =
      (soft || why === rejection.dark || why === rejection.busy) &&
      metrics.light >= 0.3 &&
      metrics.light < 0.5 &&
      metrics.chroma >= 0.02 &&
      metrics.rival < 0.05;
    const paper =
      why === rejection.ground &&
      metrics.chroma >= 0.04 &&
      metrics.base >= 0.75 &&
      metrics.calm >= 0.35;
    if (shade || paper) {
      const folds = foldedDye(
        art,
        own,
        ids.length,
        g.tone,
        view,
        shade ? "shade" : "paper",
      );
      if (
        folds &&
        (!soft || folds.span >= 0.2) &&
        folds.background < 0.25 &&
        !visible({ ...metrics, ...folds })
      )
        return { reason: "", metrics, folds, ...placement };
    }
    if (
      why === rejection.ground &&
      ["上衣", "衣袖"].includes(g.label) &&
      g.polygons.length >= 2 &&
      metrics.chroma >= 0.04 &&
      metrics.calm >= 0.22 &&
      metrics.rival < 0.05
    ) {
      const rescue = sleeveDye(
        small,
        scene,
        g,
        art,
        mask,
        view,
        own,
        ids.length,
        metrics,
      );
      if (rescue) return { ...rescue, ...placement };
    }
    return { reason: why, metrics, ...placement };
  });
}
