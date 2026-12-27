// Diagnostic for an unmarked answer outside the inferred cloth outline.
// The original binary verdict stays unchanged. Restore the actual image
// aspect ratio before measuring the shortest distance to each segment.
export function distanceOutside(point, polygons, { width, height }) {
  if (!point) return null;
  const toPixel = ([x, y]) => [(x * width) / 1000, (y * height) / 1000];
  const [x, y] = toPixel(point);
  let nearest = Infinity;
  for (const shape of polygons) {
    const points = shape.map(toPixel);
    for (const [i, [ax, ay]] of points.entries()) {
      const [bx, by] = points[(i + 1) % points.length];
      const u = bx - ax,
        v = by - ay;
      const t = Math.max(
        0,
        Math.min(1, ((x - ax) * u + (y - ay) * v) / (u * u + v * v || 1)),
      );
      nearest = Math.min(nearest, Math.hypot(x - ax - t * u, y - ay - t * v));
    }
  }
  return Number.isFinite(nearest) ? nearest : null;
}
