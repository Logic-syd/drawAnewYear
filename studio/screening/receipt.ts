export type Structure = "分腿双筒" | "连片裙摆" | "不明";
export type LowerLabel = "裤装" | "长裙" | "不明";
export function reviewRecord(value: unknown, expected: string) {
  if (!value || typeof value !== "object") return;
  const { model, hash, structure, evidence, label } = value as Record<
    string,
    unknown
  >;
  if (
    typeof model !== "string" ||
    !expected ||
    !(model === expected || model.startsWith(expected + "-")) ||
    typeof hash !== "string" ||
    !/^[a-f0-9]{64}$/.test(hash) ||
    typeof evidence !== "string" ||
    !evidence.trim() ||
    evidence.length > 80 ||
    /[<>\u0000-\u001f]/u.test(evidence) ||
    (structure !== "分腿双筒" &&
      structure !== "连片裙摆" &&
      structure !== "不明") ||
    (label !== "裤装" && label !== "长裙" && label !== "不明")
  )
    return;
  return { model, hash, structure, evidence: evidence.trim(), label } as const;
}
