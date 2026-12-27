import { brush, type Ctx } from "./brush.ts";

const bronze = "#925a29",
  gold = "#edbd65",
  light = "#fff0b0",
  navy = "#173451";
function loom(c: Ctx) {
  const b = brush(c);
  const { path, oval, at } = b;
  function trim(d: string, width = 2.8) {
    path(d, "", bronze, width + 1);
    path(d, "", gold, width);
    path(d, "", light, 0.65);
  }
  function silk(d: string, base: string, w: number, skew = 0) {
    path(d, base, "#774125", 1.3);
    const g = c.createLinearGradient(-w, 100 - skew, w, 100 + skew);
    const stops: [number, string][] = [
      [0, "#411c2844"],
      [0.11, "#48162c0a"],
      [0.21, "#fff8df32"],
      [0.3, "#45162426"],
      [0.34, "#42162c10"],
      [0.47, "#fff8f011"],
      [0.6, "#fff8df00"],
      [0.71, "#460a262c"],
      [0.8, "#fffeef26"],
      [1, "#31132755"],
    ];
    for (const [t, col] of stops) g.addColorStop(t, col);
    c.fillStyle = g;
    c.fill();
  }
  function mirror(fn: () => void) {
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      fn();
      c.restore();
    }
  }
  function bloom(
    x: number,
    y: number,
    r: number,
    petals: number,
    tint: string,
  ) {
    at(x, y, r / 8, () => {
      for (let j = 0; j < petals; j++)
        at(
          0,
          0,
          1,
          () =>
            path(
              "M0 0 C-1 -1 -4 -6 -2 -7 Q0 -9 2 -7 C4 -6 1 -1 0 0Z",
              tint,
              bronze,
              0.6,
            ),
          (j * 2 * Math.PI) / petals,
        );
      oval(0, 0, 2.1, 2.1, light, bronze, 0.7);
    });
  }
  return { ...b, trim, silk, mirror, bloom };
}

// A pleated wrap, cinched to one side with knotted vermilion silk.
export function apron(c: Ctx, color: string) {
  const { path, oval, at, trim, silk, bloom } = loom(c);
  c.save();
  c.lineJoin = "round";
  c.lineCap = "round";
  oval(-3, 206, 77, 5, "#071f214f");
  // Hanging ends of the sash behind the apron.
  const red = "#b43b26";
  path(
    "M-42 46 C-70 41 -64 83 -92 99 L-77 96 L-73 105 C-60 92 -58 62 -40 62Z",
    red,
    bronze,
  );
  path("M-48 53 C-66 59 -63 82 -82 97", "", gold, 1.1);
  path(
    "M-45 47 C-58 41 -81 29 -76 15 C-72 4 -48 25 -40 43Z",
    "#d15a36",
    bronze,
  );
  path("M-63 25 Q-75 22 -46 43 Q-53 32 -63 25", "#8e2c22", gold, 1);
  const cut =
    "M-43 50 Q0 63 44 43 C58 90 44 120 68 160 Q54 168 48 167 Q39 182 18 179 Q8 190 -10 187 Q-26 201 -46 194 Q-69 202 -87 182 C-63 140 -59 121 -54 92 Q-48 58 -43 50Z";
  silk(cut, color, 68, 31);
  c.save();
  c.clip();
  // Angled folds run from the ties out to each scallop.
  path(
    "M-26 48 Q-30 137 -77 195 Q-40 136 -26 48 M-7 54 Q-8 150 -54 204 Q-18 134 -7 54 M22 48 Q16 135 -26 205 Q27 162 22 48 M31 60 Q29 139 5 197 Q45 141 31 60 M44 54 Q37 142 44 178 Q56 156 44 54",
    "#29143435",
  );
  path(
    "M-9 58 Q-30 158 -68 200 L-56 201 Q-21 139 -9 58 M8 58 Q2 138 -46 206 L-26 207 Q11 117 8 58 M30 59 Q31 130 -8 200 L1 199 Q35 119 30 59 M39 52 Q43 129 25 193 L38 185 Q48 136 39 52",
    "#fffdf335",
  );
  path(
    "M-42 67 Q-46 112 -68 162 M6 68 Q-5 138 -29 169 M16 152 Q27 131 30 90",
    "",
    "#42162738",
    1,
  );
  // Small stitched leaf sprays along the lower edge.
  for (const [x, y, k] of [
    [-60, 164, 1],
    [-28, 172, 0.72],
    [3, 162, 0.7],
    [32, 150, 0.75],
  ])
    at(
      x,
      y,
      k,
      () => {
        path(
          "M-10 15 Q-5 -3 8 -11 M-5 6 Q-9 -5 -1 -11 M-5 6 Q8 8 10 -3",
          "",
          "#b68c47",
          1.1,
        );
        path(
          "M-7 11 Q-19 6 -13 -1 Q-6 2 -7 11 M-2 2 Q11 -8 10 -13 Q2 -13 -2 2",
          gold,
          bronze,
          0.45,
        );
        bloom(-3, -8, 5.6, 5, "#fff4d8");
      },
      0.16,
    );
  c.restore();
  const hem =
    "M-87 182 Q-69 202 -46 194 Q-26 201 -10 187 Q8 190 18 179 Q39 182 48 167 Q54 168 68 160";
  trim(hem);
  c.save();
  path(cut);
  c.clip();
  at(0, -6, 1, () => trim(hem, 0.85));
  c.restore();
  path("M-45 37 Q-8 51 46 32 L47 52 Q1 72 -47 57Z", red, bronze);
  trim("M-45 37 Q-8 51 46 32 M-47 57 Q1 72 47 52", 2);
  path("M-43 45 Q-8 55 38 42", "", gold, 1);
  // Bow, carved ornament, double red tassel.
  path(
    "M40 43 C37 28 24 6 13 13 Q1 27 40 43 M40 43 C50 26 84 14 84 27 Q87 44 40 43Z",
    "#cf5830",
    gold,
    1.5,
  );
  path(
    "M40 43 Q24 17 17 22 Q12 30 40 43 M40 43 Q74 23 77 30 Q80 39 40 43",
    "#8b231d",
    bronze,
    0.65,
  );
  path(
    "M39 44 C61 61 48 95 78 115 L76 101 L90 103 C58 87 80 53 39 44Z",
    red,
    gold,
    1,
  );
  path("M45 48 C68 58 54 88 77 103", "", gold, 1.9);
  at(40, 44, 1, () => {
    bloom(0, 0, 15, 8, gold);
    oval(0, 0, 8, 8, "#377b72", light, 1.7);
    oval(-2, -2, 2, 2, "#ffffd4");
  });
  for (const [x, y] of [
    [45, 103],
    [57, 124],
  ]) {
    path("M40 52 Q" + (x - 8) + " 72 " + x + " " + y, "", bronze, 2.6);
    path("M40 52 Q" + (x - 8) + " 72 " + x + " " + y, "", gold, 1.3);
    at(
      x,
      y,
      1,
      () => {
        path("M0 0 Q-6 13 -4 27 L6 24 Q2 16 0 0Z", red, "#852f1d", 1);
        path("M-1 6 L-2 24 M1 6 L3 23", "", "#ec7c42", 1);
        oval(0, 0, 3.8, 4, "#56988b", gold, 1.4);
        oval(0, 5, 3.2, 1.8, gold, bronze, 0.8);
      },
      -0.09,
    );
  }
  c.restore();
}

// A wide pleated court skirt. Only the embroidered landscape border takes dye.
export function skirtEdge(c: Ctx, color: string) {
  const { path, oval, at, trim, silk, mirror } = loom(c);
  c.save();
  c.lineJoin = "round";
  c.lineCap = "round";
  oval(0, 208, 92, 6, "#061d2150");
  const skirt =
    "M-38 27 Q0 35 38 27 C54 66 66 129 96 177 Q0 224 -96 177 C-66 129 -54 66 -38 27Z";
  const seam = "M-79 69 Q0 107 79 69";
  const base = "M-96 177 Q0 224 96 177";
  silk(skirt, "#214874", 93);
  c.save();
  c.clip();
  silk(seam + " L104 210 L-104 210Z", color, 90);
  mirror(() => {
    for (const [x, k] of [
      [11, 1],
      [22, 2],
      [33, 3],
    ]) {
      at(x, 30, 1, () => {
        c.scale(k / 2, 1);
        path("M0 0 L23 170 L37 170Z", "#14193147");
        path("M1 0 L41 168 L48 168Z", "#fff5d92c");
      });
    }
    path("M6 22 Q10 55 11 85 M32 41 L59 81", "", "#b4d2df8c", 0.7);
    // Ruyi clouds on the blue silk.
    for (const [x, y, k] of [
      [21, 54, 0.8],
      [40, 70, 0.67],
      [11, 76, 0.45],
    ])
      at(
        x,
        y,
        k,
        () => {
          path(
            "M-12 2 C-20 -2 -12 -9 -7 -5 C-9 -16 7 -14 6 -6 C12 -11 19 1 11 2 L-9 2 Q-15 2 -24 7 Q-22 3 -12 2Z",
            "#69a1aa",
            gold,
            1.3,
          );
          path(
            "M-8 -3 Q-4 0 0 -3 Q5 -8 -2 -9 Q-6 -9 -4 -6 M5 7 L19 7",
            "",
            light,
            1.15,
          );
        },
        -0.15,
      );
  });
  at(0, -6, 1, () => trim(seam, 0.9));
  trim(seam, 3.8);
  c.save();
  path(seam + " L102 207 L-102 207Z");
  c.clip();
  // Blue peaks and gilt rain lines rise through the waves.
  for (const [x, y, k] of [
    [-60, 153, 0.65],
    [60, 153, 0.65],
    [-19, 161, 0.68],
    [19, 161, 0.68],
    [0, 159, 1],
  ])
    at(x, y, k, () => {
      path(
        "M-23 13 Q-15 9 -15 -9 L-10 -15 L-7 -26 Q-4 -28 0 -39 L6 -27 L8 -22 L12 -20 L14 -9 L18 -6 L23 12 Q0 4 -23 12Z",
        navy,
        gold,
        1.5,
      );
      path(
        "M-12 6 L-9 -8 L-4 -17 L0 -31 L3 -16 L9 -12 L13 7Z",
        "#4e908d",
        light,
        0.9,
      );
      path(
        "M-6 7 L0 -21 L4 3 M16 6 L14 -3 M-15 6 L-14 -3 M-22 8 Q0 -1 22 8 M-20 12 Q0 4 20 12",
        "",
        gold,
        1.25,
      );
    });
  mirror(() => {
    path(
      "M12 167 Q22 158 30 157 C42 154 42 129 29 136 C31 127 17 129 21 135 C26 126 36 142 30 145 Q24 148 24 141 Q16 139 18 149 C14 144 11 149 13 154 Q9 153 7 158",
      "#e7eecc",
      bronze,
      0.9,
    );
    path(
      "M10 166 C36 160 42 142 28 139 C33 153 17 149 17 154 Q13 161 3 163 M30 167 C41 166 57 142 42 141 C52 148 35 157 33 158",
      "#558e91",
      gold,
      1.1,
    );
    for (const [x, y] of [
      [16, 131],
      [12, 140],
      [41, 126],
      [46, 133],
      [68, 110],
      [65, 104],
      [24, 111],
      [47, 102],
    ])
      oval(x, y, 1.35, 1.35, light, bronze, 0.4);
  });
  // Repeated gold arcs follow the curve of the hem.
  for (let i = -5; i <= 5; i++) {
    const x = i * 18;
    at(
      x,
      181 - 0.0025 * x * x,
      1,
      () => {
        path("M-12 0 Q0 -20 12 0 L12 22 L-12 22Z", color);
        path(
          "M-11 0 Q0 -19 11 0 M-8 0 Q0 -13 8 0 M-5 0 Q0 -7 5 0",
          "",
          gold,
          1,
        );
      },
      -x * 0.005,
    );
  }
  c.restore();
  at(0, -19, 1, () => path(base + " L100 208 L-100 208Z", navy));
  at(0, -19, 1, () => trim(base, 1.25));
  at(0, -5, 1, () => trim(base, 1));
  for (let i = -6; i <= 6; i++) {
    const x = i * 14;
    at(
      x,
      188 - 0.00255 * x * x,
      1,
      () => {
        path("M-7 0 L0 -4 L7 0 L0 4Z", "", gold, 0.75);
        oval(0, 0, 1.8, 1.8, light);
      },
      -x * 0.005,
    );
  }
  c.restore();
  trim(base, 2.8);
  mirror(() => path("M38 27 C54 66 66 129 96 177", "", gold, 1.3));
  path("M-39 16 Q0 23 39 16 L42 34 Q0 45 -42 34Z", "#af3f2a", bronze);
  trim("M-39 16 Q0 23 39 16 M-42 34 Q0 45 42 34", 2);
  for (const x of [-30, -19, 19, 30])
    oval(x, 29 - 0.0025 * x * x, 1.8, 1.8, gold);
  path("M-14 30 L-1 19 L14 30 L0 41Z", gold, bronze);
  oval(0, 30, 6.6, 6.6, "#589b91", light, 1.5);
  oval(-2, 28, 1.6, 1.6, "#fff");
  c.restore();
}

// A close view of the split gold robe and its flowered inner panel.
export function brocadeHem(c: Ctx, color: string) {
  const { path, oval, at, trim, silk, mirror, bloom } = loom(c);
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  oval(0, 211, 79, 6, "#071f214f");
  // The embroidered inner silk fans out below the fastening.
  const panel = "M-23 32 L23 32 Q71 120 65 193 Q0 221 -65 193 Q-71 120 -23 32Z";
  silk(panel, color, 54);
  c.save();
  c.clip();
  path(
    "M-43 95 Q-22 136 42 134 Q5 143 -43 95 M-28 74 Q33 96 63 74 Q23 107 -28 74 M-51 138 Q5 187 44 175 Q-18 205 -51 138",
    "#43112a29",
  );
  path(
    "M-44 97 Q-10 144 36 138 Q-5 155 -44 97 M-49 161 Q-16 199 36 184 Q-13 207 -49 161",
    "#fffbe724",
  );
  // Stagger the floral sprigs so the brocade repeats across the folds.
  function sprig() {
    path("M-12 11 Q-9 5 1 -3 M-8 6 Q-2 2 12 4 M-5 2 L-6 -6", "", bronze, 1.8);
    path("M-12 11 Q-9 5 1 -3 M-8 6 Q-2 2 12 4 M-5 2 L-6 -6", "", gold, 0.9);
    path(
      "M-6 4 Q-16 1 -11 -6 Q-5 -3 -6 4 M-2 4 Q2 12 12 9 Q10 3 -2 4 M1 2 Q11 -5 16 1 Q8 6 1 2Z",
      gold,
      bronze,
      0.6,
    );
    bloom(2, -5, 6.7, 6, "#f1cb80");
  }
  for (const [x, y, k, r] of [
    [0, 62, 0.55, -0.3],
    [6, 84, 0.95, 1.1],
    [-19, 104, 0.97, 0],
    [22, 115, 0.93, 0.6],
    [-4, 132, 1.13, -0.1],
    [33, 150, 1, 0.4],
    [-31, 152, 1, -0.5],
    [-3, 174, 1.16, 0.5],
  ]) {
    at(x, y, k, sprig, r);
  }
  for (const y of [185, 193]) at(0, y, 1, () => trim("M-67 -6 Q0 22 67 -6", 1));
  c.restore();
  // Ochre damask panels framing the dye.
  mirror(() => {
    const outside =
      "M0 39 L0 19 Q24 18 52 11 C62 63 84 120 94 179 Q80 192 58 198 C61 113 31 79 0 39Z";
    silk(outside, "#d49842", 85, -4);
    c.save();
    c.clip();
    for (const [x, y, k] of [
      [36, 50, 0.82],
      [57, 103, 0.65],
      [72, 157, 0.84],
    ]) {
      at(
        x,
        y,
        k,
        () => {
          oval(0, 0, 21, 21, "", "#9d6126", 0.75);
          oval(0, 0, 19, 19, "", "#ffda82", 1.3);
          for (let i = 0; i < 8; i++)
            at(
              0,
              0,
              1,
              () => {
                path(
                  "M0 -3 Q-8 -12 0 -18 Q8 -12 0 -3Z",
                  "#e6af56",
                  "#ae702c",
                  0.7,
                );
                path("M0 -7 L0 -13 M5 -12 L7 -15", "", "#ffe095", 0.8);
              },
              (i * Math.PI) / 4,
            );
          oval(0, 0, 5, 5, "#ac692b", gold, 0.8);
        },
        0.1,
      );
    }
    path(
      "M15 34 Q70 105 67 194 L61 198 Q60 110 15 34 M38 28 C61 108 74 130 81 197 Q60 141 38 28",
      "#742a183a",
    );
    path("M25 25 Q58 111 69 206 L76 203 Q60 98 25 25", "#fffac535");
    c.restore();
    const edge = "M0 39 C31 79 61 113 58 198 Q80 192 94 179";
    path(edge, "", "#643b22", 7);
    path(edge, "", "#fff1d2", 5);
    path(edge, "", gold, 1.1);
    trim("M0 19 Q24 18 52 11 Q53 17 55 25", 1.75);
    path("M1 30 Q31 28 53 21", "", bronze, 1);
    path("M0 37 C36 16 30 55 0 37 Q19 50 24 68", "", bronze, 3.8);
    path("M0 37 C36 16 30 55 0 37 Q19 50 24 68", "", light, 1.6);
    oval(24, 68, 3, 4, "#9d3626", light, 0.9);
  });
  bloom(0, 37, 11, 8, gold);
  oval(0, 37, 5.6, 5.6, navy, light, 1.2);
  oval(-1, 35, 1.4, 1.4, "#ffffed");
  c.restore();
}
