// Offline inputs only. The API transport in the browser test refuses cache misses.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { recordings } from "../selection/capture.mjs";
import { dataset, read, fingerprint, lookup } from "../portrait/cache.mjs";
import { sceneRequest } from "../vision.mjs";
import { imagesFor, recorded, lock } from "../fabric/protocol.mjs";
import { pairedRoles, assignRoles } from "./groupRoles.ts";
import { roleRequest, parseRoles } from "../roleRequest.mjs";
import { predict } from "../understanding/predict.mjs";
import { requestFor, resolveLower } from "./lower.ts";
import { parseLower } from "./lowerRequest.mjs";
import { assess } from "./assess.ts";
import { selection, applyDecisions } from "./decision.ts";

const dir = new URL("../../tests/screening/", import.meta.url);
export const brief = read(new URL("brief.json", dir));
export const folds = read(new URL("folds.json", dir));
export function validate() {
  lock();
  const sha = readFileSync(new URL("inputs.sha256", dir), "utf8");
  for (const entry of sha.trim().split(/\r?\n/)) {
    const [sum, file] = entry.split("  ");
    assert.equal(
      fingerprint(
        readFileSync(
          new URL("../../" + file, import.meta.url),
          "utf8",
        ).replaceAll("\r\n", "\n"),
      ),
      sum,
      file,
    );
  }
}
export function batch(n) {
  if (n === 6) {
    // Fresh recognition of the same 45 + 6 works, kept separate from
    // both the four historical rounds and the new ten paintings.
    const images = [...imagesFor(1), ...dataset(false, dir, sceneRequest)];
    const responses = read(new URL("cross.json", dir));
    assert.equal(images.length, 51);
    assert.equal(new Set(images.map((s) => s.pixels)).size, images.length);
    assert.equal(Object.keys(responses.scene).length, images.length);
    return { images, responses };
  }
  if (!n)
    return {
      images: dataset(false, dir, sceneRequest),
      responses: read(new URL("recordings.json", dir)),
    };
  const responses =
    n === 5
      ? { scene: recorded("scene"), verify: recorded("verify") }
      : n === 4
        ? {
            scene: read(new URL("../selection/live/variants.json", dir)),
            verify: read(
              new URL("../selection/live/variants-verify.json", dir),
            ),
          }
        : recordings(n);
  const images = imagesFor(n);
  // Additional gallery controls in the variants file are outside the 45-work comparison.
  return {
    responses,
    images:
      n === 4
        ? images.filter((s) => !["control", "gallery"].includes(s.split))
        : images,
  };
}
// Secondary role checks are keyed by the exact preview and the face list.
// A new image or changed coordinate must not reuse an old verdict.
export function groupRecords() {
  return read(new URL("groups.json", dir));
}
function inspect(s, scene) {
  if (
    scene.verification ||
    scene.people.length < 2 ||
    !scene.people.every((p) => p.kind === "女子")
  )
    return;
  const pair = pairedRoles(scene, false, assess(s.src, scene));
  if (!pair) return;
  const jpeg = Buffer.from(s.image.split(",")[1], "base64");
  const body = roleRequest(jpeg, pair.faces);
  const reply = lookup(groupRecords().receipts, body);
  assert(reply?.content && !reply.error, s.id + " 缺少多人角色复核记录");
  const review = {
    ids: pair.ids,
    ...parseRoles(reply.content, pair.ids.length),
  };
  return { hash: fingerprint(body), reply, scene: assignRoles(scene, review) };
}
// Recognition, linking and optional context check. No sampler, solver or human label.
export function visual(images, responses) {
  return images.map((s) => {
    const scene = predict(
      s,
      lookup(responses.scene, s.body),
      responses.verify,
      true,
    );
    assert(!scene.error, s.id + " " + scene.error);
    const group = inspect(s, scene);
    const { people, regions } = group?.scene ?? scene;
    return {
      ...s,
      scene: { people, regions },
      roleReceipt: group ? { hash: group.hash, reply: group.reply } : undefined,
      construction: responses.construction?.[s.pixels],
    };
  });
}
// Source catalogues already use "group" for their numeric collection ID.
// A collection is not evidence that an extra /roles request was sent.
export function roleRepliesFor(cases) {
  const replies = {};
  for (const { roleReceipt } of cases) {
    if (!roleReceipt) continue;
    const { hash, reply } = roleReceipt;
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert(reply?.content && !Object.hasOwn(replies, hash));
    replies[hash] = reply;
  }
  return replies;
}

export function scaled(sources, mode) {
  const images = unzipSync(readFileSync(new URL("images.zip", dir)), {
    filter: (e) => e.name.endsWith("-" + mode + ".rgba"),
  });
  return sources.map((s) => {
    const { size, pixels } = s.versions[mode],
      [width, height] = size;
    const data = images[s.id + "-" + mode + ".rgba"];
    assert.equal(fingerprint(data), pixels);
    assert.equal(data.length, width * height * 4);
    return { ...s, size, src: { width, height, data }, pixels };
  });
}
export function decide({ src, id, scene, construction }) {
  const checks = assess(src, scene);
  const job = requestFor(src, scene, checks);
  if (construction) {
    assert(job, id + " 多余的下装复核");
    const { index, focus, points, size } = job;
    assert.deepEqual({ index, focus, points, size }, construction.job);
    resolveLower(checks, job, parseLower(construction.reply.content));
  }
  const garments = applyDecisions(scene, checks);
  const outcome = selection(garments);
  for (const index of outcome.eligible) {
    const g = scene.regions[index];
    assert(
      !g.excluded &&
        !g.wearer.disputed &&
        g.wearer.id === g.owner &&
        g.wearer.kind === "女子",
    );
    assert(checks[index].metrics);
  }
  return { id, ...outcome, checks };
}
