import { fingerprint } from "../portrait/cache.mjs";
import { contains } from "../portrait/checks.mjs";
import { screens, protocol, validFocus } from "./metrics.mjs";
import { paired } from "./audit.mjs";

export function makeTrials(results, inputs) {
  // Questions use only a wearer's cue and the observed clothing type.
  // Fingerprint the actual test input so a changed crop cannot reuse a vote.
  const tests = [[], []];
  for (const pair of results.pairs) {
    for (const [k, r] of pair.entries()) {
      for (const t of r.targets.filter((t) => t.main)) {
        const frame = screens[0];
        let body = null;
        if (t.prompt && validFocus(r.size, t.focus)) {
          const [, , w, h] = t.focus;
          const s = frame.k * Math.min(frame.w / w, frame.h / h) * 3;
          body = {
            preview: inputs.get(r.id).preview,
            size: r.size,
            focus: t.focus,
            prompt: t.prompt,
            width: Math.round(w * s),
            height: Math.round(h * s),
          };
        }
        // Each run is a separate blind session, with independent ordering.
        const token = body
          ? fingerprint(JSON.stringify([protocol.version, k, body])).slice(
              0,
              20,
            )
          : null;
        tests[k].push({ key: t.key, id: r.id, token, body });
      }
    }
  }
  return tests;
}
export function questionSets(tests) {
  return tests.map((run) =>
    run
      .filter((t) => t.token)
      .sort((a, b) => (a.token < b.token ? -1 : a.token > b.token ? 1 : 0)),
  );
}
export function forms(tests) {
  return questionSets(tests).map((rows) => ({
    deck: fingerprint(JSON.stringify(rows.map((r) => r.token))),
    points: rows.map(() => null),
  }));
}
function one(test, ref, point) {
  if (!test.body) return { pass: false, why: "识别缺失" };
  if (point == null) return { pass: false, why: "缺少独立回答" };
  if (point === "unclear") return { pass: false, why: "无法指认" };
  if (
    !Array.isArray(point) ||
    point.length !== 2 ||
    point.some((v) => !Number.isInteger(v) || v < 0 || v > 1000)
  )
    throw Error("回答必须是千分坐标或 unclear");
  const {
    size: [W, H],
    focus: [x, y, w, h],
  } = test.body;
  const [u, v] = point;
  const src = [(x * 1000 + u * w) / W, (y * 1000 + v * h) / H];
  const pass = contains(ref.polygons, ...src);
  return { pass, point, src, why: pass ? "命中" : "未指中参照衣物" };
}
export function blindScore(tests, answers, refs) {
  const decks = questionSets(tests),
    expected = forms(tests);
  const review = tests.map((run, i) => {
    const vote = answers[i],
      actual = decks[i],
      points = new Map();
    if (vote) {
      if (
        vote.deck !== expected[i].deck ||
        !Array.isArray(vote.points) ||
        vote.points.length !== actual.length
      )
        throw Error("盲检题面或答案数不一致");
      actual.forEach((t, j) => points.set(t.token, vote.points[j]));
      if (points.size !== actual.length) throw Error("重复盲检题目");
    }
    return run.map((t) => {
      const idx = Number(t.key.split("-")[1]);
      return {
        key: t.key,
        ...one(t, refs[t.id].targets[idx], points.get(t.token)),
      };
    });
  });
  const pairs = review[0].map((t, i) => {
    if (review[1][i]?.key !== t.key) throw Error("两轮题目不一致");
    return [t, review[1][i]];
  });
  const stats = paired(pairs),
    missing = review.flat().filter((r) => r.why === "缺少独立回答").length;
  return {
    stats,
    missing,
    pass:
      !missing &&
      stats.total === protocol.totals.blind &&
      stats.count >= protocol.minimums.blind,
    pairs,
  };
}

// No mixing successes from different subjects, screens, or rounds.
// A skipped subject cannot be made up by a second successful subject.
export function jointScore(after, blind) {
  const keys = new Map(blind.pairs.map((p) => [p[0].key, p]));
  const rows = after.pairs.map((pair) =>
    pair.map((r, i) => {
      const main = r.targets.filter((t) => t.main);
      const pass =
        r.pass && !!main.length && main.every((t) => keys.get(t.key)?.[i].pass);
      return { id: r.id, multi: r.multi, small: r.small, pass };
    }),
  );
  const counts = {
    paintings: paired(rows),
    multi: paired(rows.filter(([r]) => r.multi)),
    small: paired(rows.filter(([r]) => r.small)),
  };
  const failed = rows.filter((p) => p.some((r) => !r.pass)).map(([r]) => r.id);
  const pass = Object.entries(counts).every(
    ([k, v]) =>
      v.total === protocol.totals[k] && v.count >= protocol.minimums[k],
  );
  return { counts, failed, pass };
}
