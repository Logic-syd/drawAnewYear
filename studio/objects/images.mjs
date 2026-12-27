// This function can also run in an isolated browser during offline replay.
export async function render(file, edge) {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    const k = Math.min(1, edge / Math.max(width, height));
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(width * k)),
      Math.max(1, Math.round(height * k)),
    );
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpeg = await canvas.convertToBlob({
      type: "image/jpeg",
      quality: 0.91,
    });
    return { width, height, ctx, jpeg };
  } finally {
    bitmap.close();
  }
}

export function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error("无法读取预览"));
    reader.readAsDataURL(blob);
  });
}

// Read the original pixel whose projection belongs to the selected analysis
// pixel. A downsampled blend is never silently returned as an original colour.
export function originalPoint(bitmap, image, sample) {
  const projection = (at, full, n) => [
    Math.max(0, Math.ceil((at * full) / n - 0.5)),
    Math.min(full, Math.ceil(((at + 1) * full) / n - 0.5)),
  ];
  const [x, x1] = projection(sample.x, bitmap.width, image.width);
  const [y, y1] = projection(sample.y, bitmap.height, image.height);
  const w = x1 - x,
    h = y1 - y;
  const ctx = new OffscreenCanvas(w, h).getContext("2d");
  ctx.drawImage(bitmap, x, y, w, h, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  let best = Infinity,
    point;
  for (let n = 0; n < w * h; n++) {
    if (pixels[4 * n + 3] !== 255) continue;
    const rgb = Array.from(pixels.slice(n * 4, n * 4 + 3));
    const delta = rgb.reduce((s, v, c) => s + (v - sample.rgb[c]) ** 2, 0);
    if (delta >= best) continue;
    best = delta;
    point = {
      x: x + (n % w),
      y: y + Math.floor(n / w),
      hex:
        "#" +
        rgb
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("")
          .toUpperCase(),
    };
  }
  return best <= 30 * 30 ? point : undefined;
}

export async function overlay(mask, { width, height }) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const buffer = ctx.createImageData(width, height);
  for (let i = 0; i < mask.length; i++)
    if (!mask[i]) {
      buffer.data[4 * i] = 13;
      buffer.data[4 * i + 1] = 32;
      buffer.data[4 * i + 2] = 36;
      buffer.data[4 * i + 3] = 185;
    }
  ctx.putImageData(buffer, 0, 0);
  return dataUrl(await canvas.convertToBlob({ type: "image/png" }));
}
