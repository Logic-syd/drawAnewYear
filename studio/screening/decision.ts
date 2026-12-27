import type { Garment } from "../garmentDyes.ts";
import type { Scene } from "../scene.ts";
import type { Checked, Decision } from "./assess.ts";

export type Selection = { keep: boolean; eligible: number[]; reason: string };
export function applyDecisions(scene: Scene, checks: Decision[]): Checked[] {
  if (scene.regions.length !== checks.length) throw Error("筛画记录缺失");
  return scene.regions.map((g, index) => {
    const screening = checks[index];
    if (!screening || (!screening.reason && (!screening.metrics || g.excluded)))
      throw Error("衣物筛选结果不完整");
    return {
      ...g,
      ...(screening.upper
        ? {
            ...screening.upper,
            label: "上衣",
            modelLabel: g.modelLabel ?? g.label,
            description: undefined,
            sleeves: undefined,
          }
        : {}),
      ...(!screening.reason &&
      screening.construction &&
      g.label !== screening.construction.label
        ? {
            label: screening.construction.label,
            modelLabel: g.modelLabel ?? g.label,
            description: undefined,
            sleeves: undefined,
          }
        : {}),
      screening,
      ...(screening.reason ? { excluded: screening.reason } : {}),
    };
  });
}

// Keep the original, stable garment indices, including all excluded people.
export function selection(garments: Garment[]): Selection {
  const eligible: number[] = [];
  const rejects: Decision[] = [];
  for (const [i, g] of garments.entries()) {
    const d = (g as Checked).screening;
    if (!d) throw Error("缺少筛画记录");
    if (!g.excluded && !d.reason && d.metrics) eligible.push(i);
    else rejects.push(d);
  }
  // Lead with the reason for the largest piece in the original. Different
  // automatic crops can magnify a bystander and obscure the main issue.
  const reasons = [
    ...new Set(
      rejects
        .sort((a, b) => (b.metrics?.original || 0) - (a.metrics?.original || 0))
        .filter((t) => t.metrics || !rejects.some((k) => k.metrics))
        .map((t) => t.reason)
        .filter(Boolean),
    ),
  ];
  return {
    keep: !!eligible.length,
    eligible,
    reason: eligible.length
      ? ""
      : reasons.slice(0, 2).join("，") || "未识别到衣物",
  };
}
