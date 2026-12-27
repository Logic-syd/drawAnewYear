import { applyRoleReview, reviewPositions } from "./roleReview.ts";
import { linkScene } from "./scene.ts";
import { faceSheet, applyVerification, type Verification } from "./closeup.ts";
export async function clothing(
  endpoint: string,
  canvas: OffscreenCanvas,
  img: ImageData,
  source: ImageData,
  candidates: { points: Int32Array; tone: number[]; rank: number }[],
) {
  const scale = Math.min(1, 960 / Math.max(canvas.width, canvas.height));
  const thumb = new OffscreenCanvas(
    Math.max(1, Math.round(canvas.width * scale)),
    Math.max(1, Math.round(canvas.height * scale)),
  );
  thumb.getContext("2d")!.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  const jpeg = await thumb.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  const response = await fetch(endpoint, {
    method: "POST",
    body: jpeg,
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "视觉服务不可用");
  const sheet = faceSheet(source, result.people);
  let verification: Verification | import("./roleReview.ts").Review | undefined;
  let reviewed = result;
  const faces = reviewPositions(result.people);
  if (sheet) {
    const checked = await fetch(
      new URL("/verify?count=" + sheet.ids.length, endpoint),
      {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: sheet.image,
      },
    );
    const data = await checked.json();
    if (!checked.ok) throw Error(data.error || "人物复看失败");
    verification = { ids: sheet.ids, verdicts: data.verdicts };
    reviewed = applyVerification(result, verification);
  } else if (faces) {
    const checked = await fetch(new URL("/roles?faces=" + faces, endpoint), {
      method: "POST",
      body: jpeg,
    });
    const data = await checked.json();
    if (!checked.ok) throw Error(data.error || "人物角色复核失败");
    const role = {
      ids: result.people.map((p: { id: number }) => p.id),
      roles: data.roles,
    };
    reviewed = applyRoleReview(result, role);
    verification = role;
  }
  const scene = linkScene(reviewed);
  const { width: w, height: h } = img;
  const ctx = new OffscreenCanvas(w, h).getContext("2d")!;
  const occupied = new Uint8Array(w * h);
  const patches = [];
  for (const { polygons, excluded } of scene.regions) {
    if (excluded) continue;
    ctx.clearRect(0, 0, w, h);
    for (const polygon of polygons) {
      ctx.beginPath();
      for (const [x, y] of polygon) ctx.lineTo((x * w) / 1000, (y * h) / 1000);
      ctx.closePath();
      ctx.fill();
    }
    const alpha = ctx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < w * h; i++)
      if (alpha[i * 4 + 3] >= 128) occupied[i] = 1;
  }
  // Use model polygons as a location prior only. Keep the connected patch intact.
  for (const { points, tone, rank } of candidates) {
    let hits = 0;
    for (const i of points) hits += occupied[i];
    const fraction = hits / points.length;
    const area = points.length / (w * h);
    if (area < 0.008 || area > 0.15 || fraction < 0.23 || tone[0] < 0.32)
      continue;
    const score = Math.sqrt(rank) * Math.pow(hits, 0.65) * fraction ** 0.6;
    patches.push({ points, tone, rank: score, label: "衣物候选" });
  }
  let detail: OffscreenCanvas | undefined;
  let info;
  if (result.sam && patches.length) {
    const patch = patches.sort((a, b) => b.rank - a.rank)[0];
    const seed = ctx.createImageData(w, h);
    for (const i of patch.points) seed.data.set([255, 255, 255, 255], i * 4);
    ctx.putImageData(seed, 0, 0);
    const encode = async (blob: Blob) =>
      btoa(
        Array.from(new Uint8Array(await blob.arrayBuffer()), (b) =>
          String.fromCharCode(b),
        ).join(""),
      );
    const res = await fetch(new URL("/refine", endpoint), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        image: await encode(jpeg),
        seed: await encode(await ctx.canvas.convertToBlob()),
      }),
    });
    const refined = await res.json();
    if (!res.ok) throw Error(refined.error || "SAM 2 分割失败");
    info = refined.info;
    if (refined.mask) {
      const bitmap = await createImageBitmap(
        new Blob(
          [Uint8Array.from(atob(refined.mask), (c) => c.charCodeAt(0))],
          { type: "image/png" },
        ),
      );
      detail = new OffscreenCanvas(bitmap.width, bitmap.height);
      const dc = detail.getContext("2d")!;
      dc.drawImage(bitmap, 0, 0);
      bitmap.close();
      const pixels = dc.getImageData(0, 0, detail.width, detail.height);
      for (let i = 0; i < pixels.data.length; i += 4)
        pixels.data[i + 3] = pixels.data[i];
      dc.putImageData(pixels, 0, 0);
      patch.label = "SAM 2 衣物候选";
    } else patch.label = "原色块（回退）";
  }
  return {
    patches,
    model: result.model,
    detected: scene.regions.length,
    people: scene.people,
    verification: verification && { ...verification, original: result.people },
    garments: scene.regions,
    detail,
    info,
  };
}
