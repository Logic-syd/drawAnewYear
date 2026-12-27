import { readFileSync } from "node:fs";
import { read, fingerprint } from "../portrait/cache.mjs";
import { folder } from "./inputs.mjs";
export const protocol = read(new URL("protocol.json", folder));
// Keep these imports out of the studio and out of the paid collector.
export function references() {
  const files = {};
  for (const [name, sha] of Object.entries(protocol.files)) {
    const s = readFileSync(new URL("../" + name, folder), "utf8").replaceAll(
      "\r\n",
      "\n",
    );
    if (fingerprint(s) !== sha) throw Error(name + " 与冻结参照不一致");
    files[name] = JSON.parse(s);
  }
  const prev = files["portraits/reference.json"],
    current = files["understanding/reference.json"];
  if (current.prior !== prev.revision || protocol.revision !== current.revision)
    throw Error("参照版本不一致");
  const cases = {},
    all = [];
  for (const [key, base] of [
    ["development", "portraits"],
    ["holdout", "understanding"],
  ]) {
    const list = files[base + "/sources.json"];
    let persons = 0,
      clothes = 0;
    for (const { id } of list) {
      const old = prev.cases[id],
        r = current.cases[id];
      if (!r?.people.length || !r.targets.length || cases[id])
        throw Error(id + " 缺少参照或重复");
      const targets = r.targets.map((t, i) => {
        const prior = old?.targets[i];
        if (prior && (t.original !== i || t.person !== 0))
          throw Error(id + " 原参照有误");
        const data = prior ?? t;
        if (
          !r.people[t.person] ||
          !data.labels.length ||
          !data.tones.length ||
          !data.polygons.length ||
          data.polygons.some(
            (poly) =>
              poly.length < 3 ||
              poly.some(
                (p) =>
                  p.length !== 2 ||
                  !p.every((x) => Number.isInteger(x) && x >= 0 && x <= 1000),
              ),
          )
        )
          throw Error(id + " 衣物标注无效");
        return {
          ...data,
          person: t.person,
          main: !!prior || i === 0,
          layer: protocol.layers[id]?.[i] ?? null,
        };
      });
      if (old?.targets.length > targets.length) throw Error(id + " 缺少原参照");
      persons += r.people.length;
      clothes += targets.length;
      cases[id] = {
        ...r,
        targets,
        legacy: !!old?.targets.length,
        note: old?.note,
      };
    }
    if ([list.length, persons, clothes].join() !== protocol.split[key].join())
      throw Error("验收样本数量不符");
    all.push(...list);
  }
  for (const field of ["pixels", "sha256", "preview", "id"])
    if (new Set(all.map((s) => s[field])).size !== all.length)
      throw Error("重复样本 " + field);
  return cases;
}
