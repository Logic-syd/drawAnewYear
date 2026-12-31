import type { Ctx } from "./brush.ts";

// Model the sheen as a small change in the dye's brightness. A fixed wash
// of cream or brown would recolour the whole piece, especially on dark silk.
export function silkTones(dye: string) {
  const rgb = parseInt(dye.slice(1), 16);
  const r = rgb >> 16,
    g = (rgb >> 8) & 255,
    b = rgb & 255;
  // Dark colours need smaller steps for comparable visible contrast.
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const scale = 0.6 + (0.4 * luma) / 255;
  // Highlights clip on near-white cloth. Soften the opposing shadow too.
  const shadow = Math.min(1, 0.4 + (255 - luma) / 50);
  return (light: number) => {
    const shift = Math.round(light * scale * (light < 0 ? shadow : 1));
    const channel = (v: number) => Math.min(255, Math.max(0, v + shift));
    return `rgb(${channel(r)},${channel(g)},${channel(b)})`;
  };
}

export function silkSheen(
  c: Ctx,
  tone: ReturnType<typeof silkTones>,
  axis: [number, number, number, number],
  stops: [number, number][],
) {
  const gradient = c.createLinearGradient(...axis);
  for (const [position, light] of stops)
    gradient.addColorStop(position, tone(light));
  c.fillStyle = gradient;
  c.fill();
}
