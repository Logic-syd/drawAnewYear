export const themes = [
  {
    name: "妈妈的新衣",
    line: "给妈妈挑一抹春色",
    image: "mirror",
    crop: [290, 392, 238, 238],
    tasks: [
      ["mirror", 0],
      ["bunian", 1],
      ["mirror", 1],
      ["guoguo", 1],
    ],
  },
  {
    name: "给家里添置新家具",
    line: "把新年的喜气搬回家",
    image: "mirror",
    crop: [61, 479, 252, 252],
    tasks: [
      ["mirror", 2],
      ["yeyan", 2],
      ["yeyan", 3],
    ],
  },
  {
    name: "吃年夜饭啦",
    line: "摆好碗筷，等一家人团圆",
    image: "yeyan",
    crop: [277, 84, 124, 124],
    tasks: [
      ["yeyan", 4],
      ["yeyan", 5],
    ],
  },
] as const;
