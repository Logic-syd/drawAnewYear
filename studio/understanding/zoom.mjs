import { roleJob } from "./roleJobs.mjs";
import { parseRoles } from "../roleRequest.mjs";
import { applyRoleReview } from "../roleReview.ts";
import { faceSheet, applyVerification } from "../closeup.ts";
import { parseScene, closeupRequest, parseCloseup } from "../vision.mjs";
import { lookup } from "../portrait/cache.mjs";
import { folder } from "./inputs.mjs";

export const zoomRecords = new URL("checks.json", folder);
export function zoomJob(source, response) {
  if (!response || response.error) return null;
  const scene = parseScene(response.content);
  const sheet = faceSheet(source.src, scene.people);
  if (!sheet) return null;
  return {
    id: source.id,
    ids: sheet.ids,
    body: closeupRequest(Buffer.from(sheet.image), sheet.ids.length),
  };
}
export function reviewed(source, response, cache) {
  const initial = parseScene(response.content),
    job = zoomJob(source, response);
  if (!job) {
    const roles = roleJob(source, response);
    if (!roles) return { scene: initial };
    const row = lookup(cache, roles.body);
    if (!row || row.error) throw Error(row?.error ?? "缺少同请求角色复核记录");
    const check = {
      ids: roles.ids,
      ...parseRoles(row.content, roles.ids.length),
    };
    return {
      scene: applyRoleReview(initial, check),
      check,
      raw: initial,
      usage: row.usage,
    };
  }
  const row = lookup(cache, job.body);
  if (!row || row.error) throw Error(row?.error ?? "缺少同请求局部复看记录");
  const check = { ids: job.ids, ...parseCloseup(row.content, job.ids.length) };
  return {
    scene: applyVerification(initial, check),
    check,
    raw: initial,
    usage: row.usage,
  };
}
