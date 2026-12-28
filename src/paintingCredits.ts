// Fixed to the image ID, since several albums share a title. See docs/sources.md.
// Keep attributions, signatures and approximate dates distinct from authorship.
type Credit = readonly [byline: string, collection?: string];

const palace = "故宫博物院藏";
const met = "大都会艺术博物馆藏";
const cleveland = "克利夫兰艺术博物馆藏";
const wellcome = "惠康收藏馆藏";
const beauties: Credit = ["清代 · 宫廷画师", palace];
const wu: Credit = ["清 · 1890年 · 吴嘉猷", "上海博物馆藏"];
const qianlong: Credit = ["清乾隆 · 苏州版画 · 作者不详", met];
const lateQing: Credit = ["清末 · 作者不详", met];
const nineteenth: Credit = ["清 · 19世纪 · 作者不详", met];
const album: Credit = ["19世纪晚期 · 作者不详", met];
const zhou: Credit = ["清 · 约1890年 · Zhou Pei Qun", wellcome];
const woodblock: Credit = ["清乾隆 · 木版画 · 作者不详", cleveland];

const entries: Record<string, Credit> = {
  T00: ["明 · 仇英", "台北故宫博物院藏 · 局部"],
  A03: beauties,
  A05: wu,
  M01: beauties,
  M02: beauties,
  M03: beauties,
  M04: beauties,
  M05: beauties,
  M06: beauties,
  M07: beauties,
  M08: beauties,
  Y10: beauties,
  L01: ["年代、作者待考"],
  L03: qianlong,
  L04: qianlong,
  L05: ["清嘉庆 · 苏州版画 · 作者不详", met],
  L06: qianlong,
  L07: ["明 · 阮祖德", met],
  L08: [qianlong[0]],
  L09: qianlong,
  L10: qianlong,
  L12: nineteenth,
  L13: ["清代 · 作者不详", met],
  L14: nineteenth,
  L16: qianlong,
  L17: [qianlong[0]],
  L18: qianlong,
  L19: qianlong,
  L20: ["清 · 19世纪中叶 · 传任熊"],
  L22: ["清 · 19世纪 · 姜学诗", met],
  L23: ["清 · 1882年 · 款署黄山寿"],
  L24: ["清 · 1823年 · 改琦"],
  L25: qianlong,
  L26: qianlong,
  L28: qianlong,
  L30: ["清 · 1882年 · 胡锡珪", met],
  X05: woodblock,
  X06: woodblock,
  N01: ["清 · 约1890年 · 作者不详", "库珀休伊特设计博物馆藏"],
  N04: wu,
  N05: ["清 · 约1800年 · 作者不详", wellcome],
  N06: ["清代 · 作者不详", palace],
  N07: ["清 · 约1850年 · 作者不详", wellcome],
  N08: woodblock,
  N09: woodblock,
  N10: ["清 · 18世纪 · 作者不详"],
  R62: ["清道光时期 · 作者不详", palace],
  R64: lateQing,
  R65: ["清 · 约1800年 · 作者不详", wellcome],
  R67: ["清 · 19世纪 · 作者不详", wellcome],
  R70: zhou,
  R71: nineteenth,
  R72: ["清乾隆时期 · 或为郎世宁、金廷标合绘", palace],
  R73: album,
  R74: lateQing,
  R75: zhou,
  R79: nineteenth,
  R81: album,
  R82: ["清代 · 作者不详", palace],
  R83: nineteenth,
  R84: lateQing,
  R88: lateQing,
  R89: zhou,
  R90: nineteenth,
};

export function paintingCredit(id: string) {
  const entry = entries[id];
  if (!entry) return;
  const [byline, collection] = entry;
  return { byline, collection, full: entry.join(" · ") };
}
