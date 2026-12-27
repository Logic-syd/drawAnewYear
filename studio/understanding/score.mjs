import { contains, overlap } from "../portrait/checks.mjs";
import { protocol } from "./reference.mjs";

// Each prediction can be assigned at most once. With at most six annotated
// figures in a picture, an exact bitmask assignment is small and deterministic.
export function pair(scores) {
  const n = scores.length;
  if (!n) return [];
  if (n > 16) throw Error("参照匹配规模过大");
  const options = new Map([[0, { value: 0, indices: Array(n).fill(-1) }]]);
  for (let j = 0; j < scores[0].length; j++) {
    const prev = [...options];
    for (const [mask, { value, indices }] of prev) {
      for (let i = 0; i < n; i++) {
        const s = scores[i][j];
        if (mask & (1 << i) || s === null) continue;
        const next = mask | (1 << i),
          total = value + s;
        if ((options.get(next)?.value ?? -Infinity) >= total) continue;
        const copy = indices.slice();
        copy[i] = j;
        options.set(next, { value: total, indices: copy });
      }
    }
  }
  const count = (x) => x.indices.filter((i) => i >= 0).length;
  return [...options.values()].sort(
    (a, b) => count(b) - count(a) || b.value - a.value,
  )[0].indices;
}
const ageMatches = (role, kind) =>
  role === "不定" ||
  (role === "成人" ? ["女子", "男子"].includes(kind) : kind === "孩童");
const distance = (p, q) =>
  Math.hypot(p.face[0] - q.face[0], p.face[1] - q.face[1]);
export function grade(ref, pred) {
  const { people, regions } = pred;
  // Do not match people using their predicted clothes or array order.
  const faces = pair(
    ref.people.map((p) =>
      people.map((q) => {
        const d = distance(p, q);
        return d <= protocol.distance ? -d : null;
      }),
    ),
  );
  const persons = ref.people.map((p, i) => {
    const q = people[faces[i]];
    return {
      name: p.name,
      role: p.role,
      point: p.face,
      id: q?.id ?? null,
      distance: q ? distance(p, q) : null,
      correct: !!q && ageMatches(p.role, q.kind),
    };
  });
  const extra = people.filter((_, i) => !faces.includes(i)).map((q) => q.id);
  const complete =
    !pred.error && !extra.length && persons.every((q) => q.correct);
  const grid = ref.targets.map((t) =>
    regions.map((g) => {
      const iou = overlap(t.polygons, g.polygons),
        person = persons[t.person];
      const position = iou >= protocol.minOverlap,
        owner = position && person.correct && person.id === g.owner;
      const label = t.labels.includes(g.label),
        tone = t.tones.includes(g.tone);
      return {
        iou,
        position,
        owner,
        label,
        tone,
        joint: owner && label && tone,
        layer: !t.layer || t.layer === g.layer,
      };
    }),
  );
  const map = (key) =>
    pair(grid.map((row) => row.map((g) => (g[key] ? g.iou : null))));
  const located = map("position"),
    owned = map("owner"),
    joint = map("joint");
  const targets = ref.targets.map((t, i) => {
    const index =
      joint[i] >= 0 ? joint[i] : owned[i] >= 0 ? owned[i] : located[i];
    const g = grid[i][index];
    let reason = "";
    if (joint[i] < 0) {
      if (located[i] < 0) reason = "未单独定位这件衣物";
      else if (owned[i] < 0) reason = "未匹配到正确的穿着者";
      else
        reason =
          [!g.label && "衣类不符", !g.tone && "色系不符"]
            .filter(Boolean)
            .join("、") || "与另一件共用了轮廓";
    }
    const layer = t.layer ? joint[i] >= 0 && g.layer : null;
    return {
      piece: t.piece,
      person: t.person,
      main: t.main,
      index,
      iou: g?.iou ?? 0,
      located: located[i] >= 0,
      owner: owned[i] >= 0,
      correct: joint[i] >= 0,
      layer,
      reason,
    };
  });
  const success = complete && targets.every((t) => !t.main || t.correct);
  const strict = complete && targets.every((t) => t.correct);
  return { persons, extra, complete, targets, success, strict };
}

export function linkPick(ref, scene, grade, pick, size) {
  if (!pick?.garment) return -1;
  const g = scene.regions[pick.garment.index];
  if (!g) return -1;
  const point = pick.sample.map((v, i) => (1000 * (v + 0.5)) / size[i]);
  return ref.targets.findIndex((t) => {
    const person = grade.persons[t.person];
    return (
      person.correct &&
      g.owner === person.id &&
      t.labels.includes(g.label) &&
      t.tones.includes(g.tone) &&
      contains(t.polygons, ...point) &&
      overlap(t.polygons, g.polygons) >= protocol.minOverlap
    );
  });
}

export function metrics(rows) {
  const people = rows.flatMap((r) => r.persons),
    targets = rows.flatMap((r) => r.targets);
  const value = (label, count, total, min = null) => ({
    label,
    count,
    total,
    min,
    pass: min === null ? null : !!total && count / total >= min,
  });
  const ratio = (label, list, fn, min = null) =>
    value(label, list.filter(fn).length, list.length, min);
  const hits = people.filter((p) => p.correct).length;
  return {
    complete: ratio("有效响应", rows, (r) => !r.error, 1),
    recall: value("人物召回", hits, people.length, protocol.minPeople),
    precision: value(
      "人物查准",
      hits,
      rows.reduce((n, r) => n + r.people.length, 0),
      protocol.minPeople,
    ),
    owner: ratio("衣物位置与归属", targets, (t) => t.owner, protocol.minOwner),
    joint: ratio("衣物联合命中", targets, (t) => t.correct, protocol.minJoint),
    painting: ratio(
      "整幅人物与主衣物",
      rows,
      (r) => r.success,
      protocol.minPaintings,
    ),
    strict: ratio("整幅含扩展衣物", rows, (r) => r.strict),
    multi: ratio(
      "多人画整幅",
      rows.filter((r) => r.persons.length > 1),
      (r) => r.success,
    ),
    layer: ratio(
      "明确的叠穿层次",
      targets.filter((t) => t.layer !== null),
      (t) => t.layer,
    ),
  };
}
