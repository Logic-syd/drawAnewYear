import { garmentDyes } from "./garmentDyes.ts";
import { swatches } from "./swatches.ts";
import { clothing } from "./clothing.ts";
import { inspect } from "./audit.ts";
import { analyze, solution, hex } from "./analyze.ts";
import { lab, pigments } from "../src/core.ts";
function context(w: number, h: number) {
  return new OffscreenCanvas(w, h).getContext("2d", {
    willReadFrequently: true,
  })!;
}
const png = async (c: OffscreenCanvasRenderingContext2D) =>
  new Uint8Array(
    await (await c.canvas.convertToBlob({ type: "image/png" })).arrayBuffer(),
  );
const dist = (a: number[], b: number[]) =>
  (a[0] - b[0]) ** 2 * 0.46 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
function regions(img: ImageData, guided = false) {
  const { width: w, height: h, data } = img,
    N = w * h;
  const raw = Array.from({ length: N }, (_, i) => lab(hex(data, i * 4)));
  const smooth = raw.map((v, i) => {
    const x = i % w,
      y = Math.floor(i / w);
    if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) return v;
    const s = [0, 0, 0];
    for (let j = -1; j <= 1; j++)
      for (let k = -1; k <= 1; k++) {
        const a = raw[i + j * w + k];
        for (let z = 0; z < 3; z++) s[z] += a[z] / 9;
      }
    return s;
  });
  const avg = smooth.reduce((s, v) => s.map((a, i) => a + v[i] / N), [0, 0, 0]);
  const queue = new Int32Array(N);
  const candidates: { points: Int32Array; tone: number[]; rank: number }[] = [];
  // Grow spatially connected patches at multiple tolerances, discarding borders and tiny fragments.
  for (const tolerance of [0.032, 0.053, 0.089, 0.129]) {
    const seen = new Uint8Array(N);
    for (let y = 2; y < h - 2; y += 4)
      for (let x = 2; x < w - 2; x += 4) {
        const start = y * w + x;
        if (seen[start]) continue;
        const seed = smooth[start];
        let end = 1,
          minX = w,
          minY = h,
          maxX = 0,
          maxY = 0,
          edge = 0;
        queue[0] = start;
        seen[start] = 1;
        for (let k = 0; k < end; k++) {
          const i = queue[k],
            u = i % w,
            v = Math.floor(i / w);
          minX = Math.min(minX, u);
          minY = Math.min(minY, v);
          maxX = Math.max(maxX, u);
          maxY = Math.max(maxY, v);
          if (u < 2 || u >= w - 2 || v < 2 || v >= h - 2) edge++;
          for (const j of [i - 1, i + 1, i - w, i + w]) {
            if (j < 0 || j >= N || seen[j] || Math.abs((j % w) - u) > 1)
              continue;
            if (
              dist(seed, smooth[j]) < tolerance * tolerance &&
              dist(smooth[i], smooth[j]) < 0.0064
            ) {
              seen[j] = 1;
              queue[end++] = j;
            }
          }
        }
        const area = end / N,
          box = (maxX - minX + 1) * (maxY - minY + 1);
        if (
          area < 0.0018 ||
          area > 0.245 ||
          end / box < 0.17 ||
          edge > Math.sqrt(end) * 0.45 ||
          maxX - minX < 4 ||
          maxY - minY < 4
        )
          continue;
        // Score the whole patch, not the first pixel that happened to seed it.
        const tone = [0, 0, 0];
        for (let i = 0; i < end; i++)
          for (let ch = 0; ch < 3; ch++) tone[ch] += smooth[queue[i]][ch] / end;
        const chroma = Math.hypot(tone[1], tone[2]);
        const contrast = Math.hypot(tone[1] - avg[1], tone[2] - avg[2]);
        if (area < 0.004 && chroma < 0.065 && contrast < 0.053) continue;
        const common = contrast < 0.034 || chroma < 0.035;
        const accent =
          chroma > 0.06 &&
          (tone[1] < 0 || tone[2] < 0 || tone[1] > tone[2] * 1.15);

        const rank =
          ((0.035 +
            chroma +
            contrast * 0.9 +
            Math.sqrt(dist(tone, avg)) * 0.2) *
            (common ? 0.55 : 1) *
            (accent ? 1.55 : 1) *
            Math.min(0.34, area ** 0.42) *
            (end / box) ** 0.32) /
          (1 + edge / Math.sqrt(end));
        candidates.push({ points: queue.slice(0, end), tone, rank });
      }
  }
  // Find small accents split by brush lines. Bridge gaps only for grouping,
  // never add the intervening background to the output mask.
  for (const [da, db] of [
    [-1, 0],
    [0, -1],
    [1, -0.38],
    [0.25, 1],
  ]) {
    const signal = smooth.map(
      (v) => (v[1] - avg[1]) * da + (v[2] - avg[2]) * db,
    );
    const limit = Math.max(
      0.033,
      signal.slice().sort((a, b) => b - a)[Math.floor(N * 0.006)] * 0.69,
    );
    const seen = new Uint8Array(N);
    for (let start = 0; start < N; start++) {
      if (seen[start] || signal[start] < limit) continue;
      queue[0] = start;
      seen[start] = 1;
      let end = 1;
      const tone = [0, 0, 0];
      let contrast = 0;
      for (let pos = 0; pos < end; pos++) {
        const i = queue[pos],
          x = i % w,
          y = Math.floor(i / w);
        for (let k = 0; k < 3; k++) tone[k] += smooth[i][k];
        contrast += signal[i];
        for (let dy = -3; dy <= 3; dy++)
          for (let dx = -3; dx <= 3; dx++) {
            if (x + dx < 3 || x + dx >= w - 3 || y + dy < 3 || y + dy >= h - 3)
              continue;
            const j = i + dy * w + dx;
            if (
              !seen[j] &&
              signal[j] >= limit &&
              dist(smooth[start], smooth[j]) < 0.018
            ) {
              seen[j] = 1;
              queue[end++] = j;
            }
          }
      }
      if (end < Math.max(45, N * 0.0015) || end > N * 0.075) continue;
      for (let k = 0; k < 3; k++) tone[k] /= end;
      const chroma = Math.hypot(tone[1], tone[2]);
      if (
        chroma < 0.033 ||
        Math.hypot(tone[1] - avg[1], tone[2] - avg[2]) < 0.045
      )
        continue;
      const rank =
        (chroma + contrast / end) * Math.min(0.33, (end / N) ** 0.32) * 1.25;
      candidates.push({ points: queue.slice(0, end), tone, rank });
    }
  }
  const chosen: typeof candidates = [];
  for (const item of candidates.sort((a, b) => b.rank - a.rank)) {
    if (chosen.length >= (guided ? 200 : 28)) break;
    // Conservative heuristic for light flesh tones on portraits, not face detection.
    let warm = 0;
    for (const i of item.points) {
      const r = data[i * 4],
        g = data[i * 4 + 1],
        b = data[i * 4 + 2];
      if (
        r > 183 &&
        g > 122 &&
        r > g + 13 &&
        g > b + 12 &&
        g - b < 75 &&
        r - g < 80
      )
        warm++;
    }
    if (warm > item.points.length * 0.6) continue;

    chosen.push(item);
  }
  return chosen;
}
async function processImage(blob: Blob, previous: string[], endpoint?: string) {
  const img = await createImageBitmap(blob);
  const original = [img.width, img.height];
  if (Math.min(...original) < 24 || img.width * img.height > 80e6) {
    img.close();
    throw Error("尺寸不支持");
  }
  const z = Math.min(1, 1440 / Math.max(...original)),
    w = Math.round(img.width * z),
    h = Math.round(img.height * z);
  const c = context(w, h);
  c.fillStyle = "white";
  c.fillRect(0, 0, w, h);
  c.drawImage(img, 0, 0, w, h);
  img.close();
  const source = c.getImageData(0, 0, w, h);
  const factor = Math.min(1, 420 / Math.max(w, h)),
    sw = Math.max(1, Math.round(w * factor)),
    sh = Math.max(1, Math.round(h * factor));
  const small = context(sw, sh);
  small.drawImage(c.canvas, 0, 0, sw, sh);
  const pixels = small.getImageData(0, 0, sw, sh);
  const vision = endpoint
    ? await clothing(endpoint, c.canvas, pixels, source, regions(pixels, true))
    : null;
  const patches = vision
    ? vision.patches
    : regions(pixels).map((p) => ({ ...p, label: "" }));
  const files: Record<string, Uint8Array> = { "image.png": await png(c) };
  const parts: Array<{
    name: string;
    mask: string;
    color: string;
    areaPercent: number;
    recipe: string[];
    mixed: string;
    score: number;
    passed: boolean;
    n: number;
    x: number;
    y: number;
    sample: number[];
  }> = [];
  const thumb = context(sw, sh);
  thumb.drawImage(small.canvas, 0, 0);
  const preview = context(sw, sh);
  preview.drawImage(small.canvas, 0, 0);
  const history = previous.map(lab);
  const used = new Uint8Array(sh * sw);
  const selected: number[][] = [];
  const difference = (a: number[], b: number[]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const nearest = (v: number[], set: number[][]) =>
    set.reduce((min, x) => Math.min(min, difference(v, x)), 1);
  const novelty = (v: number[]) =>
    0.26 + 0.74 * Math.min(1, nearest(v, history) / 0.14);
  const sameHue = (v: number[], x: number[]) => {
    const a = Math.hypot(v[1], v[2]),
      b = Math.hypot(x[1], x[2]);
    return (
      Math.min(a, b) > 0.047 && (v[1] * x[1] + v[2] * x[2]) / (a * b) > 0.91
    );
  };
  const priority = (p: (typeof patches)[number]) =>
    p.rank *
    (vision ? 1 : novelty(p.tone)) *
    Math.min(1, nearest(p.tone, selected) / 0.18);
  while (patches.length && parts.length < (vision ? 1 : 3)) {
    patches.sort((a, b) => priority(b) - priority(a));
    const p = patches.shift()!;
    if (
      p.points.some((i) => used[i]) ||
      nearest(p.tone, selected) < 0.074 ||
      selected.some((x) => sameHue(x, p.tone))
    )
      continue;
    const j = parts.length;
    const m = small.createImageData(sw, sh);
    p.points.forEach((i) => m.data.set([255, 255, 255, 255], i * 4));
    small.putImageData(m, 0, 0);
    const mask = context(w, h);
    mask.drawImage(vision?.detail ?? small.canvas, 0, 0, w, h);
    const rgba = mask.getImageData(0, 0, w, h).data;
    const a = analyze(source, rgba);
    if (!a) continue;
    const v = lab(a.color);
    if (nearest(v, selected) < 0.1 || selected.some((x) => sameHue(x, v)))
      continue;
    // Reject a second shade from the same muted family even at a different lightness.
    if (
      selected.some(
        (x) =>
          Math.hypot(v[1] - x[1], v[2] - x[2]) < 0.038 &&
          Math.abs(v[0] - x[0]) < 0.22,
      )
    )
      continue;
    selected.push(v);
    p.points.forEach((i) => (used[i] = 1));
    const r = solution(a.color);
    const path = "mask-" + (j + 1) + ".png";
    files[path] = await png(mask);
    parts.push({
      ...a,
      name: p.label || "区域" + (j + 1),
      mask: path,
      areaPercent: +((100 * a.n) / (w * h)).toFixed(2),
      recipe: r.steps.map((i) => pigments[i]),
      mixed: r.color,
      score: r.score,
      passed: r.score >= 99,
    });
    preview.globalAlpha = 0.92;
    preview.drawImage(vision?.detail ?? small.canvas, 0, 0, sw, sh);
  }
  // Choose the lead using the actual exported color. Keep every alternate in the package.
  const quality = (p: (typeof parts)[number]) => {
    const v = lab(p.color),
      gap = nearest(v, history);
    return (
      (p.passed ? 10 : 0) +
      (gap >= 0.06 ? 2 : 0) +
      novelty(v) +
      Math.min(0.25, Math.hypot(v[1], v[2])) * 3 +
      Math.min(0.2, p.areaPercent * 0.03)
    );
  };
  parts.sort((a, b) => quality(b) - quality(a));
  files["preview.png"] = await png(preview);
  const checks = await inspect(files, parts);
  const jpeg = await thumb.canvas.convertToBlob({
    type: "image/jpeg",
    quality: 0.8,
  });
  const thumbnail =
    "data:image/jpeg;base64," +
    btoa(
      Array.from(new Uint8Array(await jpeg.arrayBuffer()), (b) =>
        String.fromCharCode(b),
      ).join(""),
    );
  return {
    w,
    h,
    original,
    ...(vision
      ? {
          vision: {
            model: vision.model,
            detected: vision.detected,
            people: vision.people,
            verification: vision.verification,
            garments: vision.garments,
            sam2: vision.info,
          },
        }
      : {}),
    parts,
    swatches: vision ? garmentDyes(source, vision.garments) : swatches(source),
    files,
    checks,
    thumbnail,
    thumb: await png(thumb),
  };
}
onmessage = async (e) => {
  try {
    const result = await processImage(
      e.data.file,
      e.data.previous,
      e.data.endpoint,
    );
    postMessage(result, {
      transfer: [...Object.values(result.files), result.thumb].map(
        (u) => u.buffer,
      ),
    });
  } catch (err) {
    postMessage({ error: err instanceof Error ? err.message : "解码失败" });
  }
};
