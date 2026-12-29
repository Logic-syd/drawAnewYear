import spectral from "spectral.js";

type Paint = spectral.Color;
type Dose = [Paint, number];
type Response = { lift: number; brake: number };
const cache = new WeakMap<Paint, WeakMap<Paint, Response>>();

function distance(a: Paint, b: Paint) {
  const [l, x, y] = a.OKLab;
  const [m, u, v] = b.OKLab;
  return Math.hypot(l - m, x - u, y - v);
}

// Probe each ordered pair once in the original spectral model, before
// rounding to display RGB. Adding blue to yellow differs from the reverse.
function response(base: Paint, add: Paint) {
  let row = cache.get(base);
  if (!row) cache.set(base, (row = new WeakMap()));
  const saved = row.get(add);
  if (saved) return saved;
  const first = spectral.mix([base, 4], [add, 1]);
  const second = spectral.mix([base, 4], [add, 2]);
  const a = distance(base, first);
  const b = distance(first, second);
  const value = {
    lift: a > 0 ? 1.25 * Math.max(0, (0.55 * (a + b)) / a - 1) : 0,
    brake: 0.75 * Math.max(0, Math.min(1, a / 0.1 - 1)),
  };
  row.set(add, value);
  return value;
}

// Inputs are the core's accumulated amounts in palette order. Only adjust
// optical weight; the actual dose, capacity, and saved counts stay intact.
function mix(...doses: Dose[]) {
  if (doses.length === 1) return doses[0][0];
  const total = doses.reduce((sum, [, n]) => sum + n, 0);
  const portions = doses.map(([paint, n]): Dose => [paint, n / total]);
  const squares = portions.reduce((sum, [, n]) => sum + n * n, 0);
  const adjusted = portions.map(([paint, n]): Dose => {
    let lift = 0,
      brake = 0;
    for (const [base, amount] of portions) {
      if (amount <= n) continue;
      const ratio = Math.max(Number.EPSILON, n / amount);
      const pair = response(base, paint);
      // Corrections fade out smoothly as the two amounts approach equality.
      const strength = amount * (1 - ratio) ** 4;
      lift += (pair.lift * strength) / ratio ** 0.75;
      brake += pair.brake * strength;
    }
    if (lift > 0) {
      // A mixture of several base paints already gives a light pigment
      // more influence than a single base does. Avoid boosting it twice.
      const diversity = 1 - (squares - n * n) / (1 - n) ** 2;
      lift *= Math.max(0, 1 - 1.5 * paint.luminance * diversity);
    }
    // Spectral.js squares its input factors when computing concentration.
    return [paint, n * Math.sqrt((1 + lift) / (1 + brake))];
  });
  return spectral.mix(...adjusted);
}

export default { Color: spectral.Color, mix } satisfies typeof spectral;
