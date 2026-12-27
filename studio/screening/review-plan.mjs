// Offline diagnostic. A candidate for a closer look is still a skip.
// Never send a request, change the recommendation, or use the filename.
import { rejection } from "./assess.ts";

export function reviewPlan(vision) {
  const { people, garments, selection } = vision ?? {};
  if (
    selection?.keep !== false ||
    selection.eligible?.length !== 0 ||
    !Array.isArray(people) ||
    !Array.isArray(garments)
  )
    return;
  for (const [index, g] of garments.entries()) {
    const p = people.find((person) => person.id === g.owner);
    if (!p || p.id !== g.wearer?.id || !g.screening?.reason) continue;
    const reason = g.screening.reason;
    // Do not retry an uncertain adult/child classification. In the role
    // reviewer a conflict *between* adults retains the original adult
    // kind, a conflict involving children or unknowns becomes 未明.
    if (
      reason === "角色判断不一致" &&
      people.length === 1 &&
      p.disputed &&
      (p.kind === "男子" || p.kind === "女子") &&
      ["上衣", "外衣", "外袍", "长裙", "披风", "马甲"].includes(g.label) &&
      g.tone &&
      !["黑", "白", "灰", "未明"].includes(g.tone)
    )
      return { action: "核对单人肖像", owner: p.id, index, reason };
    if (
      reason === rejection.separated &&
      p.kind === "女子" &&
      !p.disputed &&
      g.polygons?.length >= 2
    )
      return { action: "分清上衣与下装", owner: p.id, index, reason };
  }
}
