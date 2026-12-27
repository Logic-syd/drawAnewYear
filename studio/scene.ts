import type { Garment } from "./garmentDyes.ts";

export type Person = {
  id: number;
  kind: "女子" | "男子" | "孩童" | "未明";
  face: [number, number];
  cue: string;
  observation?: string;
  modelKind?: Person["kind"];
  disputed?: boolean;
};
export type Layer = "主衣" | "外罩" | "内搭" | "下装";
export type Scene = { people: Person[]; regions: Garment[] };

// The input and the model see the entire painting. Position comes from
// face coordinates, never from the colour, file name, or order of import.
function identify(p: Person, people: Person[]): Person {
  const [x, y] = p.face;
  const peers = people.filter((q) => q.kind === p.kind && q.id !== p.id);
  // A fan, mirror and book look similar in a miniature. Use visible posture
  // and relative position for the player, keep the full observation for audit.
  const pose =
    [
      ["俯身", "俯身"],
      ["坐", "坐着"],
      ["站|立在|立于", "站着"],
      ["低头|垂首", "低头"],
      ["仰|抬头", "抬头"],
      ["扬袖|举袖", "扬袖"],
      ["横吹|吹笛|横持笛", "横持乐器"],
      ["抱.*[孩婴童]", "抱孩子"],
      ["探身", "探身"],
      ["伸手", "伸手"],
      ["戴冠", "戴冠"],
    ].find(([re]) => new RegExp(re).test(p.cue))?.[1] ?? "";
  let where = "";
  if (peers.length === 1) {
    const [u, v] = peers[0].face;
    where =
      Math.abs(x - u) > Math.abs(y - v)
        ? x < u
          ? "左边"
          : "右边"
        : y < v
          ? "上方"
          : "下方";
  } else if (peers.length > 1) {
    const min = (axis: number) => Math.min(...peers.map((q) => q.face[axis]));
    const max = (axis: number) => Math.max(...peers.map((q) => q.face[axis]));
    where =
      x < min(0)
        ? "最左边"
        : x > max(0)
          ? "最右边"
          : y < min(1)
            ? "最上方"
            : y > max(1)
              ? "最下方"
              : x < 500
                ? "中间偏左"
                : "中间偏右";
  } else if (!pose) where = "画中";
  const cue =
    where + pose + "的" + (p.disputed || p.kind === "未明" ? "人物" : p.kind);
  return { ...p, observation: p.cue, cue };
}

const bounds = (g: Garment) => {
  const y = g.polygons.flat().map((p) => p[1]);
  return [Math.min(...y), Math.max(...y)];
};
// A cape or apron is not itself a torso garment. If a substantial blouse
// crosses the centre of the skirt and is the only top, it is the main upper
// garment. Disjoint cuffs, a side sliver, and a top under a vest stay inner.
function soleTop(g: Garment, wardrobe: Garment[]) {
  if (g.label !== "上衣" || g.layer !== "内搭") return false;
  const others = wardrobe.filter((p) => p !== g);
  const waist = others.filter((p) => p.layer === "下装" || p.label === "围裙");
  if (
    !waist.length ||
    !others.some((p) => p.layer === "外罩") ||
    !others.every(
      (p) => p.layer === "下装" || ["披风", "披帛", "围裙"].includes(p.label),
    )
  )
    return false;
  const xs = waist.flatMap((p) => p.polygons.flat().map((q) => q[0]));
  const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
  const width = Math.max(...xs) - Math.min(...xs);
  return (
    width > 0 &&
    g.polygons.some((poly) => {
      const x = poly.map((p) => p[0]);
      return (
        Math.min(...x) < middle &&
        Math.max(...x) > middle &&
        Math.max(...x) - Math.min(...x) >= width / 3
      );
    })
  );
}
// A sleeveless coat that reaches the bottom of the outfit reads as a long
// outer layer. A waist-length vest has a separate upper garment beneath it.
// Keep all original polygons and model terminology for inspection.
function layers(g: Garment, wardrobe: Garment[], people: Person[]): Garment {
  if (soleTop(g, wardrobe))
    return {
      ...g,
      modelLayer: g.layer,
      layer: "主衣",
      description: "披挂下的主上衣",
    };
  // If a nearer person's head obscures the lower edge and a separate skirt
  // is visible, the length of the upper garment cannot be inferred safely.
  if (
    g.label === "外袍" &&
    g.layer === "主衣" &&
    wardrobe.some((p) => p.layer === "下装")
  ) {
    const [top, hem] = bounds(g);
    const xs = g.polygons.flat().map((p) => p[0]);
    const blocked = people.some(
      ({ id, face: [x, y] }) =>
        id !== g.owner &&
        x >= Math.min(...xs) &&
        x <= Math.max(...xs) &&
        Math.abs(y - hem) < 0.2 * (hem - top),
    );
    if (blocked)
      return {
        ...g,
        modelLabel: g.label,
        label: "外衣",
        description: "下缘被人物遮挡的外衣",
      };
  }
  const vest = wardrobe.find((p) => p.label === "马甲" && p.layer === "外罩");
  if (!vest) return g;
  const [top, bottom] = bounds(vest);
  const base = Math.min(...wardrobe.map((q) => bounds(q)[0]));
  const hem = Math.max(...wardrobe.map((q) => bounds(q)[1]));
  const long =
    bottom - top > 0.74 * (hem - base) &&
    wardrobe.some((q) => q !== vest && q.layer !== "下装");
  if (long && g === vest)
    return { ...g, modelLabel: g.label, label: "外衣", description: "长罩衣" };
  if (
    !long &&
    g.label === "外袍" &&
    g.tone !== vest.tone &&
    g.polygons.length >= 2
  ) {
    const under = g.polygons.filter((poly) => {
      const y = poly.map((p) => p[1]);
      return Math.min(...y) < (top + bottom) / 2 && Math.max(...y) > top;
    });
    if (under.length >= 2)
      return {
        ...g,
        modelLabel: g.label,
        modelLayer: g.layer,
        label: "上衣",
        layer: "内搭",
        description: "马甲下的上衣",
        sleeves: under,
      };
  }
  return g;
}

export function linkScene(scene: Scene): Scene {
  const people = scene.people.map((p) => identify(p, scene.people));
  const byId = new Map(people.map((p) => [p.id, p]));
  const regions = scene.regions.map((g) => {
    const wearer = byId.get(g.owner!);
    if (!wearer || !g.layer) throw Error("衣物缺少人物归属");
    // All detected people remain in the analysis even if they are outside
    // this theme. They must not be used as substitute sources of a dye.
    const excluded = wearer.disputed
      ? "角色判断不一致"
      : wearer.kind === "女子"
        ? undefined
        : wearer.kind === "未明"
          ? "穿着者待确认"
          : wearer.kind + "的衣物不用于妈妈的新衣";
    const own = scene.regions.filter((r) => r.owner === g.owner);
    const piece = layers(g, own, people);
    return { ...piece, wearer, ...(excluded ? { excluded } : {}) };
  });
  return { people, regions };
}
