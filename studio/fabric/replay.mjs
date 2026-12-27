// Prediction only. An offline re-run starts with untouched 1.0 requests,
// paired with the same pixels. Reference polygons are loaded in gate.mjs.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { capture, root, write } from "../selection/capture.mjs";
import { live as oldLive } from "../selection/budget.mjs";
import { read, fingerprint } from "../portrait/cache.mjs";
import { usableDye } from "../palette.ts";
import { polish, lead, recommended } from "./select.ts";
import {
  imagesFor,
  lock,
  series,
  recorded,
  orders,
  primary,
} from "./protocol.mjs";

export const layout = ({ localSample, margin, ...frame }) => frame;
export function refine(images, old, selector) {
  const rows = old.rows.map((r, i) => {
    const { id, src } = images[i];
    assert.equal(r.id, id);
    const plan = polish(
      src,
      { people: r.people, regions: r.regions },
      {
        frames: r.frames,
        swatches: r.items.map(({ primary, usable, ...piece }) => piece),
      },
    );
    assert.deepEqual(
      plan.frames.map(layout),
      r.frames.map(layout),
      id + " 画框或题干变动",
    );
    const pick = lead(plan.swatches),
      previous = primary(r);
    const items = plan.swatches.map((p) => ({
      ...p,
      primary: p === pick,
      usable: usableDye(p),
    }));
    assert.deepEqual(
      items.map((p) => p.garment),
      r.items.map((p) => p.garment),
    );
    assert.deepEqual(
      items.map((p) => p.usable),
      r.items.map((p) => p.usable),
    );
    assert.equal(
      previous?.garment.owner,
      pick?.garment.owner,
      id + " 换了人物",
    );
    assert.equal(Boolean(previous), Boolean(pick), id + " 首选覆盖面发生变化");
    const moved =
      pick?.sample.some((v, j) => v !== previous.sample[j]) ?? false;
    return {
      ...r,
      frames: plan.frames,
      items,
      primary: pick?.garment.index,
      baseline: previous,
      changed: moved || pick?.garment.index !== r.primary,
      ready: !!pick && recommended(pick),
    };
  });
  return { ...old, version: "1.1", fabricSelector: selector, rows };
}
export function generate(n, images, selector, cached = false) {
  const entries =
    n === 5
      ? { scene: recorded("scene"), verify: recorded("verify") }
      : n === 4
        ? {
            scene: read(new URL("variants.json", oldLive)),
            verify: read(new URL("variants-verify.json", oldLive)),
          }
        : undefined;
  const baseline =
    n === 5
      ? null
      : join(
          root,
          "web/selection",
          n === 4 ? "variants" : "run-" + n,
          "candidates.json",
        );
  const old = cached && baseline ? read(baseline) : capture(n, images, entries);
  if (baseline) {
    const rules = readFileSync(
      join(root, "tests/fabric/proposals.sha256"),
      "utf8",
    );
    const hash = fingerprint(JSON.stringify(old, null, 2) + "\n");
    assert(
      rules
        .split(/\r?\n/)
        .includes(
          hash + "  " + baseline.slice(root.length).replaceAll("\\", "/"),
        ),
      "1.0 候选已变动 " + n,
    );
  }
  const result = refine(images, old, selector);
  mkdirSync(series(n), { recursive: true });
  write(join(series(n), "candidates.json"), result);
  console.log(
    "1.1",
    n,
    "共",
    images.length,
    "幅，变化",
    result.rows.filter((r) => r.changed).length,
    "推荐",
    result.rows.filter((r) => r.ready).length,
  );
  return result;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const selector = lock();
  const which = process.argv.includes("--repeat") ? [5] : orders;
  const cached = process.argv.includes("--use-verified-proposals");
  let sources;
  for (const n of which) {
    const images = n < 4 ? (sources ??= imagesFor(n)) : imagesFor(n);
    generate(n, images, selector, cached);
  }
}
