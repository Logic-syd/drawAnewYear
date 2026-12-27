import type { Decision } from "./assess.ts";
import type { Structure, LowerLabel } from "./receipt.ts";
import type { Scene } from "../scene.ts";
import type { Garment } from "../garmentDyes.ts";
type Size = { width: number; height: number };
export function lowerCrop(
  { width: w, height: h }: Size,
  scene: Scene,
  g: Garment,
) {
  if (!g.wearer || !g.owner || g.owner !== g.wearer.id || !g.anchors?.length)
    return;
  const ps = scene.regions
    .filter((r) => r.owner === g.owner)
    .flatMap((r) => r.polygons.flat());
  const [x, y] = g.wearer.face;
  const left = Math.max(
    0,
    Math.floor((w * (Math.min(...ps.map((t) => t[0]), x) - 50)) / 1000),
  );
  const top = Math.max(
    0,
    Math.floor((h * (Math.min(...ps.map((t) => t[1]), y) - 100)) / 1000),
  );
  const right = Math.min(
    w,
    Math.ceil((w * (Math.max(...ps.map((t) => t[0]), x) + 50)) / 1000),
  );
  const bottom = Math.min(
    h,
    Math.ceil((h * (Math.max(...ps.map((t) => t[1]), y) + 65)) / 1000),
  );
  const width = right - left,
    height = bottom - top;
  if (Math.min(width, height) < 64) return;
  const scale = Math.min(1, 960 / Math.max(width, height));
  const focus = [left, top, width, height] as const;
  const size = [Math.round(width * scale), Math.round(height * scale)] as const;
  const coords = ([u, v]: number[]) => [
    Math.round((u * w - 1000 * left) / width),
    Math.round((v * h - 1000 * top) / height),
  ];
  // Never point the checker at a detached anchor on a neighbouring
  // garment. Use one of the model's interior locations, not the answer.
  const anchor = g.anchors.find(([x, y]) =>
    g.polygons.some((poly) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [u, v] = poly[i],
          [a, b] = poly[j];
        if (v > y !== b > y && x < u + ((a - u) * (y - v)) / (b - v))
          inside = !inside;
      }
      return inside;
    }),
  );
  if (!anchor) return;
  const ref = [coords(g.wearer.face), coords(anchor)];
  if (ref.flat().some((v) => !Number.isInteger(v) || v < 0 || v > 1000)) return;
  return { focus, size, points: ref.map((p) => p.join(",")).join("|") };
}
export function sideView(src: Size, g: Garment) {
  if (!g.wearer || !["长裙", "裤装"].includes(g.label)) return false;
  const xy = g.polygons.flat(),
    xx = xy.map((a) => a[0]),
    yy = xy.map((a) => a[1]);
  const x = (Math.min(...xx) + Math.max(...xx)) / 2,
    y = (Math.min(...yy) + Math.max(...yy)) / 2;
  const dx = Math.abs(x - g.wearer.face[0]),
    dy = y - g.wearer.face[1];
  return (
    dy > 0 &&
    dx * src.width > dy * src.height &&
    dx > 0.7 * (Math.max(...xx) - Math.min(...xx))
  );
}

export type Construction = {
  label: LowerLabel;
  structure: Structure;
  evidence: string;
};
type Crop = NonNullable<ReturnType<typeof lowerCrop>>;
type Job = Crop & { index: number };
const unclear = "看不清是裤脚还是裙摆";
export function requestFor(
  src: Size,
  scene: Scene,
  checks: Decision[],
): Job | undefined {
  // At most one extra view. Never let a supplementary request rescue
  // an unrecognised person or an item already rejected by screening.
  let candidate: Job | undefined;
  for (const [index, g] of scene.regions.entries()) {
    const check = checks[index];
    if (
      check.reason ||
      !check.metrics ||
      g.excluded ||
      g.wearer?.kind !== "女子" ||
      g.wearer.disputed ||
      g.owner !== g.wearer.id ||
      !sideView(src, g)
    )
      continue;
    check.reason = unclear;
    const crop = lowerCrop(src, scene, g);
    if (!crop) continue;
    if (
      !candidate ||
      check.metrics.original > checks[candidate.index].metrics!.original
    )
      candidate = { ...crop, index };
  }
  return candidate;
}
export function resolveLower(
  checks: Decision[],
  job: Job,
  review?: Construction,
) {
  const d = checks[job.index];
  if (!d || !d.metrics || d.reason !== unclear)
    throw Error("复核的衣物编号不匹配");
  if (!review) return;
  const { structure, label, evidence } = review;
  if (
    !evidence?.trim() ||
    evidence.length > 80 ||
    /[<>\u0000-\u001f]/u.test(evidence)
  )
    return;
  d.construction = { structure, label, evidence };
  if (
    (label === "裤装" && structure === "分腿双筒") ||
    (label === "长裙" && structure === "连片裙摆")
  )
    d.reason = "";
}
export async function inspectLower(
  endpoint: string,
  canvas: OffscreenCanvas,
  scene: Scene,
  checks: Decision[],
) {
  const job = requestFor(canvas, scene, checks);
  if (!job) return;
  const image = new OffscreenCanvas(...job.size);
  image.getContext("2d")!.drawImage(canvas, ...job.focus, 0, 0, ...job.size);
  const jpeg = await image.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  const response = await fetch(
    new URL("/lower?points=" + job.points, endpoint),
    { method: "POST", body: jpeg },
  );
  if (response.status === 409) {
    checks[job.index].reason = "下装缺少复核，关闭沿用后可重试";
    return;
  }
  if (!response.ok) throw Error("下装复核失败，请重试这幅画");
  resolveLower(checks, job, await response.json());
}
