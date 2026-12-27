// Isolated 0.9 framing trial. Only visual predictions and the optional
// real source sample enter the cropper. No titles or evaluator polygons.
function layout([W, H], points, padding) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const xspan = x1 - x0,
    yspan = y1 - y0;
  const unit = Math.max(xspan, yspan, Math.min(W, H) * 0.17);
  let width = Math.min(W, Math.ceil(xspan + padding * unit * 2));
  let height = Math.min(H, Math.ceil(yspan + padding * unit * 2.35));
  const midX = (x0 + x1) / 2;
  const midY = (y0 + y1) / 2 - 0.18 * padding * unit;
  // Avoid a narrow strip through a single sleeve, keep some posture.
  width = Math.min(W, Math.max(width, Math.ceil(height * 0.5)));
  height = Math.min(H, Math.max(height, Math.ceil(width * 0.85)));
  const x = Math.max(0, Math.min(W - width, Math.round(midX - width / 2)));
  const y = Math.max(0, Math.min(H - height, Math.round(midY - height / 2)));
  return [x, y, width, height];
}
// A hand or another figure can hide fabric. Bring nearby faces into the
// crop instead of trimming a forehead at its edge.
function protectNeighbors([W, H], box, heads) {
  let [x, y, w, h] = box;
  let right = x + w,
    bottom = y + h;
  const pad = Math.ceil(Math.min(w, h) * 0.14);
  for (let n = 0; n < heads.length; n++) {
    let changed = false;
    for (const [u, v] of heads) {
      if (
        u < x - pad / 2 ||
        u > right + pad / 2 ||
        v < y - pad / 2 ||
        v > bottom + pad / 2
      )
        continue;
      const l = Math.max(0, Math.floor(u - pad)),
        t = Math.max(0, Math.floor(v - pad * 1.35));
      const r = Math.min(W, Math.ceil(u + pad)),
        b = Math.min(H, Math.ceil(v + pad));
      if (x > l || y > t || right < r || bottom < b) changed = true;
      x = Math.min(x, l);
      y = Math.min(y, t);
      right = Math.max(right, r);
      bottom = Math.max(bottom, b);
    }
    if (!changed) break;
  }
  return [x, y, right - x, bottom - y];
}
export function propose({ size, polygons, face, faces, sample }) {
  const [W, H] = size;
  const full = [0, 0, W, H];
  const px = ([x, y]) => [(x * W) / 1000, (y * H) / 1000];
  const fabric = polygons.flat().map(px);
  const head = px(face);
  const points = [...fabric, head];
  if (sample) points.push(sample.map((x) => x + 0.5));
  // Try a little context first, then a closer view. Keep the entire
  // composition if the crop would barely change the on-screen scale.
  // Even a complete face can leave a headdress outside the frame.
  // Reserve space above the face proportional to the composition.
  const options = [0.32, 0.24, 0.18, 0.14, 0.115].map((p) => {
    const f = layout(size, points, p);
    const room =
      faces.length === 1
        ? Math.max(f[3] * 0.265, f[2] * 0.32)
        : Math.max(f[3] * 0.205, f[2] * 0.26);
    const top = Math.max(0, Math.floor(head[1] - Math.min(H * 0.235, room)));
    if (top < f[1]) {
      f[3] += f[1] - top;
      f[1] = top;
    }
    return protectNeighbors(size, f, faces.map(px));
  });
  const zoom = ([, , w, h]) => Math.min(137 / w, 200 / h);
  const base = zoom(full);
  let best = full,
    top = 0;
  for (const crop of options) {
    const [x, y, w, h] = crop;
    const gain = zoom(crop) / base;
    if (gain < 1.1) continue;
    const edge = ([u, v]) => Math.min(u - x, v - y, x + w - u, y + h - v);
    if (sample && edge(sample.map((n) => n + 0.5)) * zoom(crop) < 10.1)
      continue;
    const score = Math.min(1.85, gain);
    if (score > top) {
      best = crop;
      top = score;
    }
  }
  return best;
}
