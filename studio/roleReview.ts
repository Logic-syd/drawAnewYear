import type { Scene, Person } from "./scene.ts";
export type Review = {
  ids: number[];
  roles: { clue: string; kind: Person["kind"] }[];
};
export function reviewPositions(people: Person[]) {
  if (people.length > 12 || !people.some((p) => p.kind !== "女子")) return null;
  return people.map((p) => p.face.join(",")).join("|");
}
// Only used when there is no crowded-face check. Re-evaluate the narrative
// role without disclosing the first answer. A contradictory second answer
// cannot turn a child's outfit into an eligible dye source.
export function applyRoleReview(initial: Scene, review: Review): Scene {
  if (
    review.ids.length !== initial.people.length ||
    review.roles.length !== review.ids.length ||
    review.ids.some((id, i) => initial.people[i].id !== id)
  )
    throw Error("角色编号不一致");

  const people = initial.people.map((p, i) => {
    const { kind } = review.roles[i];
    if (kind === p.kind) return p;
    // A missing classification may be filled; opposite classifications
    // are a conflict. Do not equate an unknown with an opposing vote.
    if (p.kind === "未明") return { ...p, kind, modelKind: p.kind };
    // Retain a shared adult/child classification only when both agree
    // on it. If adult labels disagree, kind records the first observation
    // and disputed suppresses any claim of a resolved role or topic.
    const adults = [p.kind, kind].every((k) => k === "女子" || k === "男子");
    return {
      ...p,
      kind: adults ? p.kind : ("未明" as const),
      modelKind: p.kind,
      disputed: true,
    };
  });
  return { people, regions: initial.regions };
}
