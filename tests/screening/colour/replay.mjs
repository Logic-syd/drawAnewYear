import assert from "node:assert/strict";
import { previewEngine } from "../../../mixing/profile.mjs";
import { enumerate } from "../../../mixing/decks.mjs";
import { pigments, score } from "../../../src/core.ts";
import { hex } from "../../../studio/analyze.ts";
import { contains } from "../../../studio/portrait/checks.mjs";
import { validFocus } from "../../../studio/framing/metrics.mjs";

// Exercise the real preview game, without calling the workshop solver.
export async function replayWeb(picks) {
  const engine = await previewEngine(),
    shortcuts = [];
  enumerate(6, (taps) => shortcuts.push(engine.mix(taps)));
  assert.equal(shortcuts.length, 3002);
  const results = picks.map(({ id, p, src }) => {
    const { color, focus, frame, garment } = p;
    const [x, y] = p.sample;
    const [l, t, w, h] = focus;
    assert.equal(p.web.engine, "0.2");
    assert(p.passed && p.web.status !== "blocked", id);
    assert(validFocus([src.width, src.height], focus));
    assert.deepEqual(frame.focus, focus);
    assert(
      Number.isInteger(x) &&
        Number.isInteger(y) &&
        x >= l &&
        x < l + w &&
        y >= t &&
        y < t + h,
      id,
    );
    assert.deepEqual(frame.localSample, [x - l, y - t]);
    assert.equal(
      src.data ? hex(src.data, 4 * (x + y * src.width)) : hex(src.pixel, 0),
      color,
      id,
    );
    assert(
      contains(
        garment.polygons,
        (1000 * (x + 0.5)) / src.width,
        (1000 * (y + 0.5)) / src.height,
      ),
      id,
    );
    const steps = p.recipe.map((name) => pigments.indexOf(name));
    const earlyBest = Math.max(...shortcuts.map((c) => score(color, c)));
    assert(
      earlyBest < 99 &&
        steps.length >= 7 &&
        steps.length <= 20 &&
        !steps.includes(-1),
      id,
    );
    const game = new engine.SeasonRound({ read: () => "", write: () => {} }, [
      { id: "A01", parts: [{ color }], measuredOpening: true },
    ]);
    const pen = new engine.Mixing(game);
    for (const [j, i] of steps.entries()) {
      pen.selected = i;
      pen.begin({ x: 161, y: 101 });
      if (j % 2) pen.move({ x: 321, y: 101 });
      pen.end();
    }
    game.confirm();
    assert.equal(game.result.color, p.mixed, id);
    assert.equal(game.result.rating, p.score, id);
    assert(p.score >= 99, id);
    return {
      id,
      name: frame.prompt,
      color,
      steps,
      earlyBest,
      tapCount: steps.length,
      tapScore: p.score,
      passed: true,
    };
  });
  return {
    results,
    early: shortcuts.length,
    total: shortcuts.length + results.length,
  };
}
