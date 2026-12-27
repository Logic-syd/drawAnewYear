import { measure } from "./measure.mjs";
import { render, originalPoint, overlay, dataUrl } from "./images.mjs";

export async function analyze(file, recognize) {
  const { width, height, ctx, jpeg } = await render(file, 960);
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const { note, items } = await recognize("detail", jpeg);
  const results = [];
  const original = await createImageBitmap(file);
  try {
    for (const item of items) {
      const { mask, metrics, sample, decision, reason } = measure(image, item);
      const point = sample && originalPoint(original, image, sample);
      const result = { item, metrics, decision, reason, point };
      if (sample && !point) {
        result.decision = "hold";
        result.reason = "原图细节较碎，找不到能代表底色的实点";
      }
      if (metrics.area) result.overlay = await overlay(mask, image);
      results.push(result);
    }
  } finally {
    original.close();
  }
  // Keep failed candidates too. The best accepted surface represents a painting.
  const order = { full: 2, local: 1, hold: 0 };
  results.sort(
    (a, b) =>
      order[b.decision] - order[a.decision] || b.metrics.full - a.metrics.full,
  );
  return {
    note,
    width,
    height,
    analysisSize: [image.width, image.height],
    results,
    photo: await dataUrl(jpeg),
  };
}
