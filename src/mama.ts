import type { Artwork } from "./gallery.ts";

// Keep these pairs apart when dealing. The palette test checks this list
// against the source colors and reference recipes without shipping the answers.
// Recording the pair on either item is sufficient.
const similar: Record<string, string[]> = {
  cloak: ["lilac"],
  royal: ["border", "knot"],
  apron: ["knot"],
  peony: ["jacket", "lilac"],
  jacket: ["lilac"],
  knot: ["lilac"],
};

export type Order = Artwork & {
  piece?: string;
  measuredOpening?: boolean;
  separateFrom: string[];
  location: string;
  question: string;
  success: string;
  miss: string;
  focus: [number, number, number, number];
};

// Dyes come from the lossless analysis bases. The display crop can change
// independently of the measured pixel, and never changes the target color.
function lesson(
  id: string,
  title: string,
  name: string,
  color: string,
  [w, h]: [number, number],
  [x, y]: [number, number],
  focus: Order["focus"],
  location: string,
  question: string,
  success: string,
  miss: string,
  note: string,
): Order {
  return {
    id,
    separateFrom: similar[id] ?? [],
    title,
    w,
    h,
    focus,
    location,
    question,
    success,
    miss,
    note,
    credit: "《" + title + "》 · " + name,
    parts: [{ name, color, sample: [x, y], x, y, r: 20 }],
  };
}

export const wardrobe = [
  lesson(
    "cloak",
    "仕女与侍女",
    "朱红披风",
    "#AA4A37",
    [669, 1440],
    [395, 472],
    [0, 0, 669, 1440],
    "女子的披风",
    "过年，给妈染件画里这样的红披风吧！",
    "这披风一披，妈得绕远点儿去拜年！",
    "这披风你先披！敢下楼妈就穿！",
    "前面那位女子的披风从发间垂到裙边。\n两道朱红，衬得深色衣裙上的圆花更亮了。",
  ),
  lesson(
    "comb",
    "双美赏蝶",
    "明黄发饰",
    "#E1C14E",
    [867, 1440],
    [280, 520],
    [175, 356, 386, 703],
    "左侧女子髻上的发饰",
    "看左边姑娘头上那弯黄，妈也想戴一个。",
    "快给妈别上，晚了又叫你姨抢走啦！",
    "你给妈戴上试试？压岁钱还要不要啦？",
    "竹叶下，两位女子挨在一起。\n左边发髻上的明黄，像一弯小月亮。",
  ),
  lesson(
    "royal",
    "淑嘉皇贵妃像",
    "藏蓝绣袖",
    "#1A4871",
    [985, 1440],
    [568, 650],
    [282, 89, 424, 778],
    "宫装的袖口",
    "这绣袖上的藏蓝，给妈也调一碟吧。",
    "这袖子真俊！妈端杯茶都得翘着手。",
    "这叫藏蓝？你把蓝藏哪儿去了？",
    "宫装上的花纹从肩头一路铺到下摆。\n找找袖口，金色绣纹就落在藏蓝上。",
  ),
  lesson(
    "apron",
    "麻姑献寿",
    "豆绿围裙",
    "#84A771",
    [883, 1440],
    [486, 755],
    [224, 185, 477, 921],
    "腰间的围裙",
    "包饺子喽，给妈染条豆绿围裙吧！",
    "真好看！今儿你包饺子，妈怕弄脏了。",
    "妈让你调个豆绿，你搁这儿调馅呢？",
    "传说麻姑为西王母祝寿。画里她乘筏而来，\n腰间一片豆绿，下面露出了红裙。",
  ),
  lesson(
    "peony",
    "赖太淑人小像",
    "桃粉簪花",
    "#D69F9F",
    [886, 1440],
    [562, 700],
    [314, 562, 342, 632],
    "鬓边的粉花",
    "蓝衣配粉花，妈就想要她鬓边那朵。",
    "快给妈拍张照！这就换上新头像！",
    "这花你自个儿戴！妈还得见人呢！",
    "女子手里捧着书，蓝衣的袖口绣满了花。\n再往上看，乌发里还藏着一朵粉花。",
  ),
  lesson(
    "border",
    "凤城公主像",
    "松绿裙边",
    "#435B44",
    [976, 1440],
    [503, 1135],
    [302, 605, 408, 736],
    "衣摆的绣纹",
    "妈想在裙边绣一道绿，就照画里这一道。",
    "你姨问哪儿请的师傅，妈说自己生的！",
    "孩子啊，你是不是工作太久，视力不行了？",
    "公主的衣摆上有山石，也有翻卷的浪花。\n蓝白浪花之间，有一道弯弯的绿纹。",
  ),
  lesson(
    "jacket",
    "仕女图册·红衣一开",
    "橘红外衫",
    "#E6704C",
    [1440, 1111],
    [439, 674],
    [299, 278, 320, 565],
    "窗边女子的外衫",
    "窗边那件红衫，给妈也染一件，初一穿！",
    "妈就穿这件！谁劝我套棉袄都没用！",
    "你这手艺，亲妈退货也收运费吗？",
    "柳枝从窗外垂下来，几乎遮住了窗格。\n顺着枝条望去，一件橘红外衫格外显眼。",
  ),
  lesson(
    "knot",
    "仙女图",
    "湖蓝绳结",
    "#5491A9",
    [822, 1440],
    [328, 1194],
    [248, 588, 405, 744],
    "腰间的蓝色绳结",
    "妈也想系个蓝绳结，跟仙女腰上那个一样。",
    "快系上！妈下楼当会儿仙女去！",
    "这颜色，仙女都得连夜下凡来退货！",
    "一根细细的蓝绳，绕在腰间打了个结。\n浅色衣裙衬着它，远看也很醒目。",
  ),
  lesson(
    "brocade",
    "雍正皇后像",
    "枣红衣摆",
    "#662A2A",
    [907, 1440],
    [473, 1113],
    [216, 503, 475, 872],
    "金袍下的绣花衣摆",
    "金袍底下露出来的那抹红，妈相中了。",
    "瞧这枣红！妈坐下都舍不得压着！",
    "枣红！枣红！要妈去给你拿颗枣吗？",
    "金色外袍向两边展开，露出枣红衣摆。\n仔细瞧，红色上面还绣着一朵朵小花。",
  ),
  lesson(
    "lilac",
    "仕女执笔图",
    "藕紫衣袖",
    "#987686",
    [817, 1440],
    [368, 679],
    [170, 292, 370, 666],
    "执笔女子的衣袖",
    "写字那姑娘的紫袖子真好看，给妈也染一对吧。",
    "这袖子得露出来！福字你替妈写！",
    "妈这笔都蘸好墨了，正好给你画个叉！",
    "女子提笔凝神，手肘处堆出几道衣褶。\n同一件衣袖，向光处浅，背光处深。",
  ),
];

export const order = wardrobe[0];
