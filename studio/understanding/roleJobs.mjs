import { parseScene } from "../vision.mjs";
import { roleRequest } from "../roleRequest.mjs";
import { reviewPositions } from "../roleReview.ts";
import { crowded } from "../closeup.ts";
import { folder } from "./inputs.mjs";
export const roleFile = (repeat) =>
  new URL((repeat ? "repeat/" : "") + "roles.json", folder);
export function roleJob(s, response) {
  if (!response || response.error) return null;
  const { people } = parseScene(response.content);
  if (crowded(s.src, people).length) return null;
  const faces = reviewPositions(people);
  if (!faces) return null;
  return {
    id: s.id,
    ids: people.map((p) => p.id),
    body: roleRequest(Buffer.from(s.image.split(",")[1], "base64"), faces),
  };
}
