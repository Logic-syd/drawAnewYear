// On a picture of several people, identical first guesses are not a
// second observation. Ask the same role reviewer used for mixed groups.
// Never send the proposed clothing, colour, labels or expected answers.
import type { Scene } from "../scene.ts";
import { applyRoleReview, type Review } from "../roleReview.ts";
import type { Decision } from "./assess.ts";

export function pairedRoles(
  scene: Scene,
  reviewed: boolean,
  checks: Decision[],
) {
  const { people, regions } = scene;
  if (reviewed || people.length < 2 || !people.every((p) => p.kind === "女子"))
    return;
  const owners = new Set(
    regions
      .filter((g, i) => !g.excluded && !checks[i].reason)
      .map((g) => g.owner),
  );
  if (!owners.size) return;
  // The service accepts at most twelve points. At most twelve garments
  // can be returned, so even a crowd fits if we omit bystanders.
  const peers =
    people.length <= 12 ? people : people.filter((p) => owners.has(p.id));
  if (!peers.length || peers.length > 12) throw Error("人物复核范围无效");
  const faces = peers.map((p) => p.face.join(",")).join("|");
  return { ids: peers.map((p) => p.id), faces };
}

export function assignRoles(scene: Scene, review: Review) {
  const selected = scene.people.filter((p) => review.ids.includes(p.id));
  const verdict = applyRoleReview({ people: selected, regions: [] }, review);
  const people = scene.people.map(
    (p) => verdict.people.find((t) => t.id === p.id) ?? p,
  );
  const regions = scene.regions.map((g) => {
    const wearer = people.find((p) => p.id === g.owner);
    if (!wearer || wearer.id !== g.wearer?.id) throw Error("无法核实穿着者");
    if (!wearer.disputed) return g;
    // Silence just the disputed wearer. A different, confirmed adult
    // remains eligible. Do not assign the disputed outfit to that adult.
    return { ...g, wearer, excluded: "角色判断不一致" };
  });
  return { people, regions };
}

export async function inspectRoles(
  endpoint: string,
  canvas: OffscreenCanvas,
  scene: Scene,
  reviewed: boolean,
  checks: Decision[],
) {
  const pair = pairedRoles(scene, reviewed, checks);
  if (!pair) return;
  const scale = Math.min(1, 960 / Math.max(canvas.width, canvas.height));
  const thumb = new OffscreenCanvas(
    Math.round(canvas.width * scale) || 1,
    Math.round(canvas.height * scale) || 1,
  );
  thumb.getContext("2d")!.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  const body = await thumb.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  const res = await fetch(new URL("/roles?faces=" + pair.faces, endpoint), {
    method: "POST",
    body,
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "人物角色复核失败");
  if (
    !Array.isArray(data.roles) ||
    !data.roles.every(
      (r: Record<string, unknown>) =>
        r &&
        typeof r.kind === "string" &&
        ["女子", "男子", "孩童", "未明"].includes(r.kind) &&
        typeof r.clue === "string" &&
        r.clue.trim() &&
        r.clue.length <= 64 &&
        !/[<>\u0000-\u001f]/u.test(r.clue),
    )
  )
    throw Error("人物角色复核格式无效");
  const review: Review = { ids: pair.ids, roles: data.roles };
  return {
    scene: assignRoles(scene, review),
    verification: { ...review, original: scene.people },
  };
}
