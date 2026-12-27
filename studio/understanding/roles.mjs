// Additional audit only, after the first held-out pass. Do not silently
// change the original adult/child criterion or any reference coordinates.
// Names are from the fixed annotation file and are NOT provided to inference.
function roleOf(ref) {
  if (ref.role === "不定") return null;
  if (ref.role === "孩童") return "孩童";
  if (/(夫人|皇后|女子|麻姑|公主|织女|皇贵妃)$/.test(ref.name)) return "女子";
  if (/(男子|牛郎)$/.test(ref.name)) return "男子";
  throw Error("人物参照缺角色 · " + ref.name);
}
export function checkRoles(truth, grade, scene) {
  const people = truth.people.map((p, i) => {
    const kind = roleOf(p);
    const who = scene.people.find((q) => q.id === grade.persons[i].id);
    const predicted = who?.disputed ? "意见冲突" : who?.kind;
    const correct =
      grade.persons[i].correct && (kind === null || predicted === kind);
    return { name: p.name, kind, predicted, correct };
  });
  const targets = grade.targets.map(
    (t) => t.correct && people[t.person].correct,
  );
  const full =
    grade.strict &&
    people.every((p) => p.correct) &&
    grade.targets.every((t) => t.layer !== false);
  return { people, targets, full };
}
export function roleMetrics(rows, limits) {
  const score = (label, items, test, min) => {
    const count = items.filter(test).length,
      total = items.length;
    return { label, count, total, min, pass: !!total && count / total >= min };
  };
  const people = rows.flatMap((r) =>
    r.roles.people.filter((p) => p.kind !== null),
  );
  return {
    known: score("明确人物角色", people, (p) => p.correct, limits.minPeople),
    dressed: score(
      "含角色的衣物联合",
      rows.flatMap((r) => r.roles.targets),
      Boolean,
      limits.minJoint,
    ),
    full: score(
      "整幅含角色及扩展",
      rows,
      (r) => r.roles.full,
      limits.minPaintings,
    ),
  };
}
