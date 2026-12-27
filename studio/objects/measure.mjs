// The input is unmarked, decoded sRGB. All geometry uses pixel centres.
// An outline only limits where we look. Its area is never the reported area.
const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});
function lab(r, g, b) {
  r = linear[r];
  g = linear[g];
  b = linear[b];
  const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b);
  const m = Math.cbrt(0.2119035 * r + 0.68069955 * g + 0.10739696 * b);
  const s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.6299787 * b);
  return [
    21.04542553 * l + 79.3617785 * m - 0.4072047 * s,
    197.79984951 * l - 242.8592205 * m + 45.05937099 * s,
    2.5904037 * l + 78.2771766 * m - 80.8675766 * s,
  ];
}
const sq = (x) => x * x;
const difference = (a, b) =>
  sq((a[0] - b[0]) * 0.48) + sq(a[1] - b[1]) + sq(a[2] - b[2]);
const close = (a, b) => difference(a, b) <= sq(8.5);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const start = (n, span) => Math.ceil((n * span) / 1000 - 0.5);

function outline(item, w, h) {
  const mask = new Uint8Array(w * h);
  const [left, top, right, bottom] = item.box.map((v, i) =>
    start(v, i % 2 ? h : w),
  );
  // Union of visible faces minus the union of exclusions (including overlaps).
  function paint(p, value) {
    for (let y = top; y < bottom; y++) {
      const v = ((y + 0.5) * 1000) / h;
      const cuts = [];
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        if (p[i + 1] > v !== p[j + 1] > v) {
          const x =
            p[i] + ((v - p[i + 1]) * (p[j] - p[i])) / (p[j + 1] - p[i + 1]);
          cuts.push(clamp(start(x, w), left, right));
        }
      }
      cuts.sort((a, b) => a - b);
      for (let k = 1; k < cuts.length; k += 2)
        mask.fill(value, y * w + cuts[k - 1], y * w + cuts[k]);
    }
  }
  for (const p of item.parts) paint(p, 1);
  for (const p of item.holes) paint(p, 0);
  return mask;
}

// Keep the entire bounding box and a margin. Limit enlargement on both axes.
function frame(box, w, h) {
  const axis = (a, b, n) => {
    const l = Math.floor((a * n) / 1000),
      r = Math.ceil((b * n) / 1000);
    const length = Math.min(n, Math.ceil(Math.max(n / 2.2, (r - l) * 1.16)));
    return [clamp(Math.round((r + l - length) / 2), 0, n - length), length];
  };
  const [x, width] = axis(box[0], box[2], w);
  const [y, height] = axis(box[1], box[3], h);
  return { x, y, width, height };
}
function median(samples) {
  return [0, 1, 2].map(
    (c) => samples.map((s) => s[c]).sort((a, b) => a - b)[samples.length >> 1],
  );
}
function anchored(mask, w, h, item, at) {
  // Take robust local colours near the proposed interior points. A bad pin
  // on a decoration should not be able to annex another colour family.
  const seeds = [];
  for (const [u, v] of item.pins) {
    const x = Math.floor((u * w) / 1000),
      y = Math.floor((v * h) / 1000);
    const index = y * w + x;
    if (
      x >= w ||
      y >= h ||
      !mask[index] ||
      seeds.some((s) => s.index === index)
    )
      continue;
    const region = [];
    for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++)
      for (let i = Math.max(0, x - 2); i <= Math.min(w - 1, x + 2); i++)
        if (mask[j * w + i]) region.push(j * w + i);
    seeds.push({ index, color: median(region.map(at)) });
  }
  const visible = new Uint8Array(mask.length);
  if (seeds.length < 2) return visible;
  const best = seeds
    .map((s) => seeds.filter((t) => close(s.color, t.color)))
    .sort((a, b) => b.length - a.length)[0];
  if (best.length < 2) return visible;
  const center = median(best.map((s) => s.color));
  const queue = new Int32Array(mask.length);
  let length = 0;
  function add(i) {
    if (!mask[i] || visible[i]) return;
    if (close(center, at(i))) {
      visible[i] = 1;
      queue[length++] = i;
    }
  }
  for (const s of best) add(s.index);
  // No global search for similar colours, no filling invisible occlusions.
  for (let k = 0; k < length; k++) {
    const i = queue[k];
    if (i % w > 0) add(i - 1);
    if (i % w < w - 1) add(i + 1);
    add(i - w);
    add(i + w);
  }
  return visible;
}

// Distance to the nearest unmeasured pixel, including outside the frame.
function interiors(mask, w, h) {
  const d = new Uint16Array(mask.length);
  for (let i = 0; i < mask.length; i++)
    if (mask[i]) {
      const x = i % w;
      d[i] =
        !x || i < w || x === w - 1
          ? 1
          : 1 + Math.min(d[i - 1], d[i - w - 1], d[i - w], d[i - w + 1]);
    }
  for (let i = mask.length - 1; i >= 0; i--)
    if (d[i] > 1) {
      d[i] =
        i >= mask.length - w
          ? 1
          : Math.min(
              d[i],
              1 + Math.min(d[i + 1], d[i + w - 1], d[i + w], d[i + w + 1]),
            );
    }
  // An odd square has one centre pixel. The four central pixels of a 2k
  // square must each support a (2k-1) square. Their union is exactly 2k
  // across, so this also works beside exclusions and on the image boundary.
  const sides = new Uint16Array(mask.length);
  for (let i = 0; i < d.length; i++) {
    if (!d[i]) continue;
    sides[i] = 2 * d[i] - 1;
    if (i < w || i % w === 0) continue;
    const even = 2 * Math.min(d[i], d[i - 1], d[i - w], d[i - w - 1]);
    if (!even) continue;
    sides[i] = Math.max(sides[i], even);
    sides[i - 1] = Math.max(sides[i - 1], even);
    sides[i - w] = Math.max(sides[i - w], even);
    sides[i - w - 1] = Math.max(sides[i - w - 1], even);
  }
  return { distance: d, sides };
}

export function measure(image, item) {
  const { width: w, height: h, data } = image;
  const at = (i) => lab(data[4 * i], data[4 * i + 1], data[4 * i + 2]);
  const surface = outline(item, w, h);
  const mask = anchored(surface, w, h, item, at);
  const view = frame(item.box, w, h);
  const area = mask.reduce((n, x) => n + x, 0);
  const total = surface.reduce((n, x) => n + x, 0);
  const full = area / (w * h),
    local = area / (view.width * view.height);
  const metrics = {
    area,
    full,
    local,
    purity: area / Math.max(1, total),
    view,
    diameter: 0,
  };
  const reject = (reason) => ({ mask, metrics, decision: "hold", reason });
  if (!area) return reject("未找到有内点支持的底色");
  const { distance, sides } = interiors(mask, w, h);
  const samples = [];
  let max = 0,
    diameter = 0;
  const stride = Math.max(1, Math.floor(area / 1800));
  for (let i = 0, n = 0; i < mask.length; i++)
    if (mask[i]) {
      max = Math.max(max, distance[i]);
      diameter = Math.max(diameter, sides[i]);
      if (n++ % stride === 0) samples.push(at(i));
    }
  const target = median(samples);
  const scale = (w, h) => Math.min(1, 160 / w, 240 / h);
  metrics.diameter = diameter * scale(view.width, view.height);
  if (full < 0.01) return reject("实色不足全画的 1%");
  if (local < 0.03) return reject("保留整件家具后，实色仍不足取景的 3%");
  if (metrics.diameter < 8) return reject("颜色分散，放不下足够宽的实色块");
  if (metrics.purity < 0.45) return reject("花纹或异色占了实面的大半");
  if (
    target[0] < 20 ||
    target[0] > 92 ||
    Math.hypot(target[1], target[2]) < 2.5
  )
    return reject("底色太接近黑、白或中性灰");
  const wide = full >= 0.03 && diameter * scale(w, h) >= 8;
  const factor = wide ? scale(w, h) : scale(view.width, view.height);
  let best = Infinity,
    index = -1;
  for (let i = 0; i < mask.length; i++)
    if (distance[i] >= max * 0.65 && sides[i] * factor >= 8) {
      const score = difference(at(i), target) + sq(3 * (1 - distance[i] / max));
      if (score < best) {
        best = score;
        index = i;
      }
    }
  if (best > sq(6)) return reject("最宽的色块难以代表这件家具的主色");
  const sample = {
    x: index % w,
    y: Math.floor(index / w),
    rgb: Array.from(data.slice(index * 4, index * 4 + 3)),
  };
  return {
    mask,
    metrics,
    sample,
    decision: wide ? "full" : "local",
    reason: wide
      ? "全画就能看清这片底色"
      : "保留整件家具，靠近看这片底色更清楚",
  };
}
