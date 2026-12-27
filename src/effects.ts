import { brush, type Ctx, red } from "./brush.ts";

export type Cue = "select" | "stroke" | "seal" | "goldSeal";
type Effect =
  { kind: "select" } | { kind: "sample" } | { kind: "score"; perfect: boolean };
const selectTime = 320,
  sealTime = 410;
const unit = (value: number) => Math.min(1, Math.max(0, value));
const ease = (t: number) => 1 - (1 - unit(t)) ** 3;

// One frame queue. Sampling reveals the reference, never paint in the dish.
// Never schedule a game action here: animation can be skipped at any time.
export function effects(
  repaint: (kind?: Effect["kind"]) => void,
  cue: (event: Cue) => void = () => {},
) {
  let active: Effect | undefined;
  let start = 0,
    elapsed = 0,
    pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    if (typeof requestAnimationFrame === "function")
      requestAnimationFrame(frame);
    else setTimeout(frame, 20);
  }
  function frame() {
    pending = false;
    const fx = active;
    if (!fx) return;
    const duration = fx.kind !== "score" ? selectTime : fx.perfect ? 1100 : 760;
    const previous = elapsed;
    elapsed = Math.max(previous, Date.now() - start);
    if (elapsed >= duration) active = undefined;
    else {
      if (fx.kind === "score" && previous < sealTime && elapsed >= sealTime)
        cue(fx.perfect ? "goldSeal" : "seal");
      schedule();
    }
    repaint(active?.kind);
  }
  return {
    play(fx: Effect) {
      active = undefined;
      if (
        typeof matchMedia === "function" &&
        matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        if (fx.kind !== "sample")
          cue(
            fx.kind === "select" ? "select" : fx.perfect ? "goldSeal" : "seal",
          );
        return;
      }
      active = fx;
      start = Date.now();
      elapsed = 0;
      if (fx.kind === "select") cue("select");
      schedule();
    },
    stop() {
      active = undefined;
    },
    get sampleWidth() {
      return active?.kind === "sample" ? ease(elapsed / selectTime) : 1;
    },
    selection(c: Ctx, x: number, y: number) {
      const t = active?.kind === "select" ? unit(elapsed / selectTime) : 1;
      const { at, oval, path } = brush(c);
      const pop = Math.sin(Math.PI * t);
      oval(x, y, 31 + 1.6 * pop, 30 + 1.6 * pop, "", red, 2.2);
      at(x + 22, y - 21, 0.75 + 0.25 * ease(t * 2) + 0.18 * pop, () => {
        oval(0, 0, 10, 10, red, "#fff8e9", 1.6);
        path("M-4.5 0 L-1 3.6 L5 -3.2", "", "#fff8e9", 2.5);
      });
    },
    score(c: Ctx, rating: number, perfect: boolean) {
      mark(c, rating, perfect, active?.kind === "score" ? elapsed : 1100);
    },
  };
}

// The score is final before the animation starts. Only its size changes.
function mark(c: Ctx, rating: number, perfect: boolean, ms: number) {
  const { at, box, path, text, oval } = brush(c);
  const reveal = unit(ms / 300);
  const impact = ms - sealTime;
  const bounce =
    0.62 + 0.38 * ease(reveal) + 0.105 * Math.sin(Math.PI * reveal);
  at(175, 189, bounce, () => {
    c.globalAlpha = 0.35 + 0.65 * ease(reveal);
    text(rating.toFixed(1) + "%", 0, 0, 42, red, true, true);
  });
  if (impact < -135) return;
  const drop = unit(1 + impact / 135);
  const press = Math.sin(Math.PI * unit(impact / 125));
  const size = 1 + 0.35 * (1 - drop * drop) - 0.075 * press;
  at(
    290,
    174,
    size,
    () => {
      c.globalAlpha = drop;
      const ink = perfect ? "#b62119" : "#bd4431";
      const line = perfect ? "#ffe298" : ink;
      box(-25, -25, 50, 50, 5, perfect ? ink : "#fff8e9", ink, 2.2);
      box(-22, -22, 44, 44, 3, "", line, 1);
      path(perfect ? MAMA_SEALS[1] : MAMA_SEALS[0], line);
    },
    -0.155,
  );
  if (impact <= 0) return;
  const t = unit(impact / (perfect ? 690 : 350));
  if (t === 1) return;
  const burst = ease(t);
  c.save();
  c.globalAlpha = 1 - t * t;
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6 + 0.19;
    const dx = Math.cos(angle),
      dy = Math.sin(angle);
    const r = 28 + burst * (11 + (i % 3) * 7);
    at(
      290 + r * dx,
      174 + 0.77 * r * dy,
      1 - t,
      () => {
        oval(0, 0, 4, 0.95, perfect ? "#d59122" : "#b64430");
      },
      angle,
    );
  }
  if (perfect) {
    for (let i = 0; i < 14; i++) {
      const angle = i * 2.4;
      // Keep flowers clear of both the digits and the seal.
      const x =
        i % 3 === 1
          ? 251 + 6 * Math.sin(angle) * burst
          : 99 - burst * (33 + 30 * Math.sin(angle));
      const y = 174 + Math.cos(angle) * 28 * burst + 4 * t * t;
      at(
        x,
        y,
        (0.4 + 0.6 * Math.sin(Math.PI * t)) * (i % 3 === 0 ? 1 : 0.72),
        () => {
          if (i % 3 === 0)
            path("M0 -9 Q1 -1 7 0 Q1 1 0 9 Q-1 1 -7 0 Q-1 -1 0 -9", "#e6a22e");
          else
            path(
              "M0 5 Q-9 -6 -1 -5 L0 -3 L2 -5 Q8 -3 0 5",
              i % 3 === 1 ? "#d94a36" : "#f2ba46",
            );
        },
        angle + t * 3,
      );
    }
  }
  c.restore();
}
