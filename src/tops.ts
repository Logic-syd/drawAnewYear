import { brush, type Ctx } from "./brush.ts";

const bronze = "#945629",
  gilt = "#f7cb75",
  flax = "#fff2cc";

// Each piece has a solid dye layer. The translucent weave and the gold
// embroidery are kept separate so the same drawing works for white or ink.
function textile(
  c: Ctx,
  cut: string,
  color: string,
  axis: [number, number, number, number],
  stops: [number, string][],
  detail: () => void,
) {
  const { path } = brush(c);
  c.save();
  c.lineJoin = "round";
  c.lineCap = "round";
  c.shadowColor = "#0713117a";
  c.shadowBlur = 6;
  c.shadowOffsetY = 3;
  path(cut, color, bronze, 1.3);
  c.shadowColor = "transparent";
  c.clip();
  const g = c.createLinearGradient(...axis);
  for (const [t, h] of stops) g.addColorStop(t, h);
  c.fillStyle = g;
  c.fill();
  detail();
  c.restore();
}
function braid(c: Ctx, d: string, w = 3) {
  const { path } = brush(c);
  path(d, "", bronze, w);
  path(d, "", gilt, w * 0.63);
  path(d, "", flax, w * 0.17);
}
function pearl(c: Ctx, x: number, y: number, r: number, stone: string) {
  const { oval } = brush(c);
  oval(x, y, r, r, stone, gilt, 0.85);
  oval(x - r * 0.28, y - r * 0.33, r * 0.29, r * 0.22, "#fff9e3");
}

export function royalSleeve(c: Ctx, color: string) {
  const { path, oval, at } = brush(c);
  const silk =
    "M-78 102 C-44 82 -24 42 11 22 C22 15 31 16 45 25 Q77 42 89 76 Q99 101 78 115 C47 137 22 165 -15 184Z";
  const shoulder = "M-4 32 C32 35 71 76 74 119";
  const cuff = "M-74 99 Q-37 117 -12 183";
  const cloud = (x: number, y: number, s: number) =>
    at(x, y, s, () => {
      path(
        "M-20 1 L-9 1 C-15 -4 -8 -9 -5 -5 C-9 -15 10 -16 8 -6 C18 -10 17 2 11 2 L1 2 C-7 2 -4 -7 1 -5 C4 -4 3 -2 1 -2 M-13 6 L8 6 M14 -2 L25 -2",
        "",
        gilt,
        1.55,
      );
    });
  c.save();
  c.lineCap = "round";
  oval(-4, 208, 69, 5, "#001c1e55");
  // A turned-back dark lining, with a second layer over the opening below.
  path(
    "M-76 103 Q-106 139 -83 173 C-64 203 -20 195 -11 177Z",
    "#352330",
    bronze,
  );
  textile(
    c,
    silk,
    color,
    [-56, 82, 27, 178],
    [
      [0, "#37141f4b"],
      [0.11, "#42252a05"],
      [0.26, "#fff7dd3e"],
      [0.42, "#fff1c500"],
      [0.7, "#180e240c"],
      [0.91, "#28152d6b"],
      [1, "#fff3d520"],
    ],
    () => {
      path(
        "M-62 103 Q-22 60 -8 52 Q-39 85 -42 104 M-11 177 Q14 136 62 123 Q24 131 -11 177 M9 132 Q38 136 70 107 Q34 126 9 132",
        "#26182c25",
      );
      path(
        "M-44 94 Q-13 61 -6 59 Q-10 67 -44 94 M35 138 Q75 114 86 98 Q70 118 35 138",
        "#fffdf527",
      );
      // A brocade strip on the upper arm.
      path(shoulder, "", "#442633", 17);
      path(shoulder, "", "#b6823d", 15);
      path(shoulder, "", "#245952", 11);
      for (const [x, y, a] of [
        [4, 34, 0.24],
        [17, 39, 0.46],
        [30, 47, 0.65],
        [42, 57, 0.83],
        [53, 69, 0.97],
        [62, 83, 1.1],
        [69, 97, 1.23],
        [73, 111, 1.41],
      ])
        at(
          x,
          y,
          1,
          () => {
            path("M-7 0 L0 -4 L7 0 L0 4Z", gilt);
            oval(0, 0, 2, 2, "#b24a3b");
            oval(0, 0, 0.8, 0.8, flax);
          },
          a,
        );
      braid(c, "M-8 39 C20 40 66 78 66 122 M5 26 C45 31 78 78 82 114", 2);
      cloud(49, 31, 0.85);
      cloud(22, 139, 0.65);
      cloud(-6, 61, 0.64);
      cloud(67, 64, 0.55);
      // Long-necked golden bird and its trailing feathers.
      path(
        "M8 106 C28 124 48 89 51 84 C57 111 27 121 18 115 C36 128 58 112 56 103 C67 114 44 133 20 122 L5 114Z",
        "#dd9c47",
        bronze,
        0.9,
      );
      path(
        "M16 111 Q38 118 51 91 M19 118 Q41 130 54 113 M-6 114 Q12 132 35 125",
        "",
        flax,
        1.1,
      );
      path(
        "M-26 94 Q-23 84 -14 91 C-8 96 -20 109 1 101 Q10 99 20 116 C8 120 -23 124 -21 104 Q-18 92 -26 94Z",
        gilt,
        bronze,
        1,
      );
      path("M-25 91 L-33 95 L-25 95Z", "#e68c46", bronze, 0.7);
      path(
        "M-25 90 Q-22 86 -14 90 Q-16 87 -9 85 Q-15 93 -25 90",
        "#c44e36",
        bronze,
        0.5,
      );
      oval(-21.5, 92.4, 1.35, 1.35, "#452935");
      path("M-16 94 C-17 108 -16 116 6 115", "", flax, 1.3);
      path(
        "M-7 103 C3 89 8 73 4 58 Q18 64 16 80 L24 64 Q30 71 21 93 Q30 89 38 79 C38 108 7 110 -7 103Z",
        "#c79046",
        bronze,
        1,
      );
      path(
        "M-5 102 Q11 83 7 62 M0 102 Q14 85 13 73 M4 102 Q21 88 24 68 M10 102 Q30 95 35 84 M17 103 Q32 98 35 93",
        "",
        flax,
        1.3,
      );
      path("M-7 104 Q2 88 10 92 Q16 94 13 98 Q8 94 5 103Z", "#268780", gilt, 1);
      path(
        "M-7 119 Q-12 129 -1 127 L5 127 M-2 119 Q-4 126 6 123",
        "",
        gilt,
        1.6,
      );
      for (const [x, y] of [
        [-8, 80],
        [31, 76],
        [-27, 107],
        [41, 98],
        [42, 126],
        [3, 139],
        [-12, 69],
        [-3, 84],
      ])
        oval(x, y, 1.1, 1.1, flax);
      // Padded wrist, wave motifs and silk piping.
      path(cuff, "", "#512f28", 19);
      path(cuff, "", "#b97a33", 17);
      path(cuff, "", "#f5c773", 13);
      for (const [x, y, a] of [
        [-60, 107, -0.76],
        [-50, 115, -0.69],
        [-40, 125, -0.61],
        [-31, 137, -0.55],
        [-23, 150, -0.42],
        [-16, 166, -0.38],
      ])
        at(
          x,
          y,
          1,
          () => {
            path("M-4 -5 Q6 -2 2 4 Q-4 8 -4 1 Q-2 -2 0 1", "", bronze, 1.2);
          },
          a,
        );
      braid(c, "M-67 90 Q-26 108 -1 176", 2.5);
    },
  );
  // Scalloped sable cuff and the band across the top of the opening.
  path(
    "M-79 99 C-50 113 -21 151 -11 182 Q-12 188 -17 187 L-18 191 L-22 189 Q-30 196 -34 193 L-37 197 L-39 194 Q-57 195 -72 185 L-75 187 L-76 182 Q-91 169 -92 148 L-95 145 L-92 142 Q-94 121 -79 99Z",
    "#362932",
    "#995f35",
    1,
  );
  at(
    -53,
    155,
    1,
    () => {
      oval(0, 0, 41, 23, "#201921", "#755243", 1);
      oval(0, 1, 34, 16, color);
      oval(0, 1, 34, 16, "#190e19ce");
      path("M-32 10 Q-3 29 32 11", "", gilt, 1.2);
    },
    0.85,
  );
  braid(c, "M-79 100 Q-38 119 -11 182", 4);
  // The little red bead loop hanging from the cuff.
  path("M-11 162 C17 142 30 157 19 175 Q7 190 -5 167Z", "", gilt, 1.5);
  for (let i = 0; i < 12; i++) {
    const a = (2 * Math.PI * i) / 12;
    pearl(c, 7 + 14 * Math.cos(a), 166 + 13 * Math.sin(a), 3.2, "#ad3325");
  }
  pearl(c, -8, 162, 5, "#328779");
  c.restore();
}

export function jacket(c: Ctx, color: string) {
  const { path, oval } = brush(c);
  c.save();
  c.lineJoin = "round";
  oval(0, 210, 75, 5, "#001c1e55");
  // Lacquer hanger showing just above the collar.
  path("M-6 12 C-6 2 10 3 6 13 L0 19 L0 27", "", gilt, 2.4);
  path(
    "M-60 49 Q-35 33 0 22 Q36 35 60 49 L55 58 Q0 32 -55 58Z",
    "#693823",
    gilt,
    1,
  );
  path("M-16 27 Q0 21 16 27 L19 62 L0 88 L-19 62Z", "#763e30", gilt, 1);
  path("M-11 32 Q0 27 11 32 L0 69Z", "#e9bc85");
  // Two hanging open sleeves, their linings and double-edge seams.
  const wing =
    "M-22 32 Q-38 36 -53 42 C-66 63 -79 97 -93 123 Q-99 139 -94 163 Q-78 178 -60 177 Q-54 157 -41 148 Q-31 137 -21 82Z";
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    textile(
      c,
      wing,
      color,
      [-87, 97, -36, 122],
      [
        [0, "#35151c45"],
        [0.25, "#fff7d50a"],
        [0.36, "#fff7e33d"],
        [0.56, "#f9dabb09"],
        [0.85, "#5b101a48"],
        [1, "#33131875"],
      ],
      () => {
        path(
          "M-52 46 C-61 83 -70 109 -97 152 Q-60 119 -52 46 M-38 81 Q-38 131 -87 179 Q-52 131 -38 81",
          "#50222a23",
        );
        path(
          "M-45 54 Q-59 111 -88 144 Q-58 126 -45 54 M-50 107 Q-55 130 -78 153 Q-53 137 -50 107",
          "#fff5d536",
        );
        path(
          "M-54 42 Q-64 93 -89 130 M-45 88 Q-47 113 -74 143",
          "",
          "#872e252e",
          1,
        );
        path("M-102 146 Q-81 167 -54 162 L-56 184 L-104 173Z", "#fdf2d5");
        braid(c, "M-100 146 Q-81 167 -54 162 M-96 158 Q-80 176 -55 173", 2);
        path("M-100 139 Q-78 158 -52 156", "", gilt, 1.3);
        for (let j = 0; j < 6; j++)
          oval(-89 + j * 5.2, 153 + 3.1 * j - 0.33 * j * j, 1.1, 1.1, flax);
      },
    );
    path("M-93 164 Q-75 172 -60 176 Q-75 181 -93 164", "#7c4134", bronze, 0.9);
    c.restore();
  }
  const cut =
    "M-18 29 L-49 42 Q-32 58 -32 103 Q-33 137 -55 191 Q-35 199 -4 200 L5 197 Q34 201 56 190 Q31 142 33 105 Q32 64 49 42 L18 29 L0 70Z";
  textile(
    c,
    cut,
    color,
    [-52, 96, 55, 96],
    [
      [0, "#441d275e"],
      [0.17, "#fff3bc17"],
      [0.25, "#fff5d538"],
      [0.36, "#681b1b20"],
      [0.5, "#fff6dd09"],
      [0.65, "#771e121b"],
      [0.78, "#fff4d939"],
      [1, "#46111163"],
    ],
    () => {
      path(
        "M-46 57 Q-33 83 15 104 Q-26 94 -46 57 M-25 107 Q5 91 23 62 Q20 90 -25 107 M-28 113 Q-32 170 -49 196 L-29 200 Q-32 165 -28 113 M-12 114 Q-5 151 -14 201 L-3 202 Q2 161 -12 114 M24 117 Q31 171 43 198 L49 195 Q29 139 24 117",
        "#5a141932",
      );
      path(
        "M-27 114 L-25 198 L-14 199 Q-21 146 -27 114 M12 114 Q14 177 5 202 L19 202 Q18 179 12 114 M-33 72 Q-24 91 8 97 Q-18 87 -33 72",
        "#ffefd731",
      );
      braid(c, "M-57 182 Q0 201 58 181 M-56 189 Q0 207 58 188", 1.9);
      // A narrow line tracing the front overlap under the sash.
      path("M-25 108 Q-24 146 -39 196", "", bronze, 2.5);
      path("M-25 108 Q-24 146 -39 196", "", gilt, 1.3);
    },
  );
  // 交领右衽. The wearer's left lapel crosses to the right hip.
  path(
    "M-15 25 L-25 31 Q-18 51 -2 71 L4 65 Q-5 55 -15 25Z",
    "#fff1cd",
    bronze,
    0.95,
  );
  path("M-23 30 Q-14 54 0 69", "", gilt, 2);
  path("M-19 30 Q-11 53 2 65", "", "#ba8043", 0.7);
  path(
    "M15 25 L25 31 Q16 65 -30 105 L-34 95 Q-1 67 15 25Z",
    "#fff1cd",
    bronze,
    0.95,
  );
  path("M23 30 Q11 63 -31 103", "", gilt, 2);
  path("M19 30 Q9 59 -32 98", "", "#ba8043", 0.7);
  path("M-34 99 Q0 107 34 99 L34 116 Q4 124 -34 116Z", "#ebcea2", bronze, 1);
  path(
    "M-33 103 Q2 111 33 103 L33 111 Q0 119 -33 111Z",
    "#8b4935",
    "#c89a56",
    0.9,
  );
  // A tied silk sash and jade ring.
  for (const side of [1, -1]) {
    c.save();
    c.scale(side, 1);
    path("M1 110 C18 114 31 102 23 116 Q15 123 1 110Z", "#ffe2a3", bronze, 1);
    path(
      "M1 111 Q18 127 14 144 L18 159 L10 155 L5 159 Q13 138 1 111Z",
      flax,
      bronze,
      1,
    );
    path("M3 113 Q14 130 11 153", "", gilt, 1);
    c.restore();
  }
  pearl(c, 0, 112, 6, "#317e76");
  path("M0 118 L0 135", "", gilt, 1.7);
  oval(0, 139, 5.3, 5.3, "", "#357768", 3);
  oval(0, 139, 7, 7, "", gilt, 0.9);
  c.restore();
}

export function silkSleeve(c: Ctx, color: string) {
  const { path, at, oval } = brush(c);
  c.save();
  c.lineJoin = "round";
  c.lineCap = "round";
  oval(0, 208, 73, 6, "#001c1e55");
  // A wide, bent silk sleeve seen from the side, gathered at the wrist.
  const cut =
    "M-69 56 Q-55 38 -32 36 Q-6 68 13 77 Q12 55 37 39 C52 28 76 41 80 66 C83 86 86 110 94 133 Q96 143 84 150 C79 167 72 188 52 193 Q35 202 11 199 C-6 204 -15 205 -29 199 C-56 207 -78 181 -77 163 C-84 150 -80 127 -70 111 Q-59 90 -69 56Z";
  textile(
    c,
    cut,
    color,
    [-66, 103, 84, 118],
    [
      [0, "#361c3833"],
      [0.15, "#fff5e646"],
      [0.3, "#ffffff04"],
      [0.46, "#46183430"],
      [0.59, "#33203953"],
      [0.75, "#fff9f03e"],
      [0.91, "#fff6ee11"],
      [1, "#36172b69"],
    ],
    () => {
      path(
        "M-70 74 Q-47 61 -8 112 Q-35 72 -57 63 M-74 119 Q-52 82 -6 112 Q-48 103 -74 119 M-72 141 Q-57 121 -4 115 Q-37 126 -72 141 M-76 159 Q-43 193 2 134 Q-43 204 -76 159 M-35 200 C-10 194 17 160 19 135 Q7 199 -35 200 M11 199 Q38 198 65 151 Q48 195 11 199 M20 102 Q65 74 61 39 Q55 71 20 102 M16 117 Q67 121 83 86 Q64 134 16 117 M12 125 Q52 147 84 148 Q61 167 12 125",
        "#3917333b",
      );
      path(
        "M-72 90 Q-35 79 -5 114 Q-41 88 -72 105 M-73 129 Q-38 112 -6 114 Q-48 104 -73 129 M-66 146 Q-32 151 7 124 Q-41 170 -66 146 M-37 192 Q8 181 15 140 Q1 173 -37 192 M-7 198 Q26 186 41 143 Q24 173 -7 198 M25 94 Q56 65 55 41 Q43 64 25 94 M21 112 Q68 97 82 78 Q78 105 21 112 M84 149 Q42 144 25 130 Q70 144 84 134",
        "#fff9ed33",
      );
      path(
        "M-65 114 Q-41 94 0 113 M-37 172 Q-3 159 3 137 M30 128 Q58 143 83 140 M39 181 Q46 175 55 155",
        "",
        "#47233768",
        1,
      );
      // A flowering twig embroidered along the lower edge.
      path(
        "M80 159 C58 168 37 181 22 172 Q11 166 4 168 M49 172 Q44 164 43 154 M30 174 Q21 187 9 185 M-60 181 Q-54 190 -34 189 Q-25 189 -21 180",
        "",
        bronze,
        1.6,
      );
      path(
        "M79 158 Q46 177 27 173 M49 171 Q43 166 44 154 M26 178 Q21 184 9 184 M-60 180 Q-54 189 -36 188",
        "",
        gilt,
        0.85,
      );
      for (const [x, y, s] of [
        [43, 153, 0.82],
        [29, 173, 1],
        [9, 167, 0.57],
        [10, 185, 0.75],
        [60, 165, 0.6],
        [65, 153, 0.5],
        [-42, 188, 0.67],
        [-23, 181, 0.74],
      ]) {
        at(
          x,
          y,
          s,
          () => {
            for (let j = 0; j < 5; j++)
              at(
                0,
                0,
                1,
                () =>
                  path(
                    "M0 0 Q-6 -5 -2 -8 L0 -7 Q7 -10 4 -4Z",
                    "#fff1d8",
                    "#b78959",
                    0.75,
                  ),
                j * Math.PI * 0.4,
              );
            oval(0, 0, 2.2, 2.2, "#be5654", gilt, 0.8);
          },
          x * 0.16,
        );
      }
      for (const [x, y, s] of [
        [40, 180, 1],
        [21, 169, -1],
        [51, 159, 1],
        [-32, 190, 1],
        [69, 160, -1],
      ])
        at(
          x,
          y,
          0.9,
          () => {
            path("M0 0 Q-2 -10 13 -10 Q10 -1 0 0", "#75958b", gilt, 0.8);
          },
          s * 1.1,
        );
    },
  );
  // Vermilion and gold cuff surrounding a lined opening.
  path(
    "M-76 52 C-75 32 -47 23 -34 33 L-13 60 Q-40 61 -65 85Z",
    "#fff6e2",
    bronze,
    1.2,
  );
  path(
    "M-72 65 Q-58 41 -28 40 L-20 51 Q-51 54 -68 75Z",
    "#bd503b",
    bronze,
    0.85,
  );
  braid(
    c,
    "M-73 64 Q-57 40 -28 40 M-68 76 Q-53 53 -20 52 M-66 85 Q-45 62 -13 60",
    2.3,
  );
  for (let i = 0; i < 4; i++)
    oval(-62 + i * 9, 61 - i * 7 + i * i * 0.72, 1.3, 1.3, gilt);
  at(
    -56,
    43,
    1,
    () => {
      oval(0, 0, 25.5, 9, "#f3d09d", bronze, 1.15);
      oval(0, 0, 22, 6, "#673842");
      path("M-18 2 Q-6 -6 14 -3 Q-12 -1 -11 5Z", "#3f242f");
    },
    -0.49,
  );
  // The writing brush from the painting, propped against the silk.
  at(
    -85,
    178,
    1,
    () => {
      path("M-2 -9 L-1 -174 Q1 -179 3 -174 L3 -9Z", "#c78942", "#5c3928", 0.85);
      path("M0 -16 L0 -174", "", gilt, 1);
      path(
        "M-2 -169 Q-4 -179 5 -176 L4 -169Z M-3 -10 L-3 -23 L4 -23 L4 -10Z",
        "#342229",
        gilt,
        0.75,
      );
      path("M-3 -10 C-10 -1 -1 6 -4 17 Q9 5 4 -10Z", "#f9ead0", "#52303a", 0.8);
      path("M-5 0 Q-2 7 -4 17 Q5 7 6 -1 L2 2 L1 -4 L0 2Z", "#2b2023");
    },
    0.38,
  );
  c.restore();
}
