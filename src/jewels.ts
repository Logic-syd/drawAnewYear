import { brush, type Ctx } from "./brush.ts";

const bronze = "#875327",
  gold = "#efc16b",
  glint = "#fff1bd";
const shade = "#481b2440",
  light = "#fffbea5c";

// Keep the dye underneath the highlights, so the same drawing works in white.
function ornament(c: Ctx, color: string) {
  const b = brush(c);
  function filigree(d: string, w = 2.5) {
    b.path(d, "", bronze, w + 1.4);
    b.path(d, "", gold, w);
    b.path(d, "", glint, 0.65);
  }
  function enamel(d: string, x: number, y: number, dx: number, dy: number) {
    b.path(d, color);
    const g = c.createLinearGradient(x, y, x + dx, y + dy);
    g.addColorStop(0, "#58242b49");
    g.addColorStop(0.25, "#fffbf500");
    g.addColorStop(0.42, light);
    g.addColorStop(0.54, "#fffbf500");
    g.addColorStop(0.8, "#fffbf500");
    g.addColorStop(1, "#58242b4d");
    c.fillStyle = g;
    c.fill();
    b.path(d, "", bronze, 1.15);
  }
  function bead(x: number, y: number, r: number, dye = "#e9cc94") {
    b.oval(x, y, r, r, dye, bronze, 1);
    b.oval(x, y - 0.16 * r, r * 0.85, r * 0.8, light);
    b.oval(x - r * 0.28, y - r * 0.4, r * 0.29, r * 0.25, "#fffcf0");
  }
  function reflect(draw: () => void) {
    for (const sign of [-1, 1]) {
      c.save();
      c.scale(sign, 1);
      draw();
      c.restore();
    }
  }
  return { ...b, filigree, enamel, bead, reflect };
}

export function hairpiece(c: Ctx, color: string) {
  const { path, at, oval, bead, filigree, enamel, reflect } = ornament(
    c,
    color,
  );
  c.save();
  c.lineJoin = c.lineCap = "round";
  c.translate(0, 111);
  c.rotate(-0.09);
  c.translate(0, -111);

  // The teeth taper into the arch, with a shorter tooth at each end.
  for (let i = -5; i <= 5; i++) {
    const k = 1 - i * i * 0.014;
    at(
      i * 13.3,
      92 + i * i * 0.79,
      1,
      () => {
        c.scale(1, k);
        enamel("M-5 0 Q-6 69 -1 105 Q0 109 1 105 Q5 74 5 0Z", -5, 0, 10, 0);
        path("M-3 15 Q-4 60 0 101 Q-2 42 0 15", "#fff4d756");
        path("M-5 17 L5 17 L5 36 Q-1 27 -5 27Z", shade);
      },
      -0.02 * i,
    );
  }

  // A fan of lotus tips and seed pearls follows the curve of the comb.
  function tip() {
    const d = "M0 4 C-17 -6 -15 -19 -5 -29 L0 -36 L5 -29 C15 -19 17 -6 0 4Z";
    enamel(d, -12, 0, 24, 0);
    path("M0 -31 Q-15 -13 0 0 Q-9 -16 0 -31", light);
    path("M0 -26 Q1 -11 0 0 M-7 -16 L0 -6 L7 -16", "", bronze, 0.85);
    path("M1 -26 L1 -7 L8 -17", "", glint, 0.85);
    bead(0, -36, 2.4);
  }
  reflect(() => {
    for (let j = 0; j < 4; j++) {
      const t = 0.18 + j * 0.205;
      at(
        101 * Math.sin(t),
        69 + 116 * (1 - Math.cos(t)),
        0.91 - j * 0.106,
        tip,
        t,
      );
    }
  });
  at(0, 66, 1.15, tip);

  const top = "M-90 111 C-70 47 70 47 90 111";
  const hem = "M-88 134 C-50 101 50 101 88 134";
  enamel(
    top + " Q96 123 88 134 C50 101 -50 101 -88 134 Q-96 123 -90 111Z",
    -92,
    0,
    184,
    0,
  );
  path("M-87 131 C-62 92 62 92 87 131 C50 98 -50 98 -87 131", shade);
  filigree(hem, 4);
  filigree(top, 3.2);
  path(
    "M-86 111 C-60 54 60 54 86 111 M-85 126 C-50 95 50 95 85 126",
    "",
    bronze,
    1,
  );
  path(
    "M-86 112 C-60 55 60 55 86 112 M-85 125 C-50 94 50 94 85 125",
    "",
    glint,
    1,
  );

  reflect(() => {
    filigree(
      "M15 88 C30 77 48 78 46 90 C44 100 31 94 37 89 M46 89 Q68 87 76 108 C79 116 68 116 68 109",
      1.3,
    );
    path(
      "M21 98 Q23 90 31 88 Q32 96 21 98 M48 96 Q56 92 64 104 Q52 104 48 96",
      gold,
      bronze,
      0.75,
    );
    bead(82, 117, 3.8, "#388379");
    for (let j = 0; j < 5; j++) {
      const x = 26 + j * 12;
      oval(x, 68 + x * x * 0.0047, 1.4, 1.4, glint, bronze, 0.5);
    }
  });
  for (let j = 0; j < 8; j++)
    at(
      0,
      87,
      1,
      () => {
        path("M0 -3 Q-12 -13 0 -22 Q12 -13 0 -3", gold, bronze, 1);
        path("M0 -6 Q-8 -13 0 -19 Q8 -13 0 -6", color, glint, 1.2);
      },
      (j * Math.PI) / 4,
    );
  bead(0, 87, 8, "#20766c");
  c.restore();
}

export function flowerPin(c: Ctx, color: string) {
  const { path, at, oval, bead, filigree, enamel } = ornament(c, color);
  c.save();
  c.lineJoin = c.lineCap = "round";

  // Paired pins, and two independently suspended strings of pearls.
  path(
    "M-8 76 L84 191 Q85 195 81 192 L-19 84Z M-21 92 L61 211 Q61 214 58 212 L-33 98Z",
    gold,
    bronze,
    1.3,
  );
  path("M16 111 L81 191 M-5 117 L57 208", "", glint, 1.6);
  for (const [x, y] of [
    [-60, 158],
    [-43, 182],
  ]) {
    filigree(`M${x} 117 L${x} ${y}`, 1);
    for (let j = y; j > 116; j -= 7) bead(x, j, 2.4);
    bead(x, y + 3, 4, "#337d70");
    at(x, y + 7, 1, () =>
      path("M0 0 C-16 21 15 21 0 0", "#fff2cc", bronze, 0.9),
    );
  }
  for (const [x, y, k, angle] of [
    [12, 70, 1, 0.94],
    [18, 83, 0.9, 1.54],
    [12, 115, 1.06, 1.92],
    [-29, 66, 0.8, -0.72],
    [-32, 118, 0.87, -2.09],
  ]) {
    at(
      x,
      y,
      k,
      () => {
        path(
          "M0 3 Q-22 -16 -18 -46 L-14 -43 C-18 -61 -5 -63 0 -81 Q6 -65 14 -56 L10 -55 Q26 -40 18 -22 L15 -25 Q13 -6 0 3",
          "#589477",
          bronze,
          1.2,
        );
        path(
          "M0 3 Q7 -40 0 -80 Q6 -64 14 -56 L10 -55 Q26 -40 18 -22 L15 -25 Q13 -6 0 3",
          "#296251",
        );
        path(
          "M0 2 Q7 -40 0 -77 M2 -26 Q-7 -30 -12 -44 M3 -35 Q13 -42 12 -49 M3 -49 Q-5 -54 -6 -62 M2 -56 Q7 -60 7 -63",
          "",
          "#e7c780",
          1,
        );
      },
      angle,
    );
  }
  at(-8, 92, 1, () => {
    // Alternating folds give the peony its uneven, overlapping silhouette.
    function petal() {
      const d =
        "M0 5 C-9 -8 -40 -37 -30 -59 Q-26 -68 -19 -65 C-18 -79 -2 -82 7 -73 Q23 -78 25 -63 C43 -49 23 -19 0 5Z";
      enamel(d, 0, -72, 0, 76);
      path(
        "M-28 -50 Q-25 -64 -15 -61 Q-11 -78 6 -70 Q16 -75 20 -64 C-3 -69 -14 -49 -7 -12 Q-20 -34 -19 -52Z",
        light,
      );
      path(
        "M-21 -48 Q-12 -14 -1 1 C2 -12 23 -15 25 -49 Q19 -30 11 -29 L15 -47 Q10 -33 4 -29 Q5 -40 0 -46 Q5 -18 -4 -21Z",
        "#68182931",
      );
      path(
        "M-16 -57 Q-19 -37 -5 -16 M-4 -64 Q-7 -39 1 -30 M11 -60 Q13 -49 9 -42",
        "",
        "#8945364a",
        0.8,
      );
      path(
        "M-27 -57 Q-24 -66 -17 -62 Q-13 -79 6 -71 Q19 -74 22 -61",
        "",
        "#fff7e2bb",
        1.6,
      );
    }
    for (const [count, size, angle] of [
      [8, 1, 0.12],
      [7, 0.72, 0.47],
      [5, 0.48, -0.18],
    ])
      for (let j = 0; j < count; j++)
        at(
          0,
          0,
          size * (1 - 0.075 * Math.cos(j * 3)),
          petal,
          angle + (2 * Math.PI * j) / count,
        );
    oval(0, 0, 16, 15, "#7233247a");
    for (let j = 0; j < 13; j++)
      at(
        0,
        0,
        j % 2 ? 0.82 : 1,
        () => {
          path("M0 -1 Q4 -8 0 -18", "", gold, 1.3);
          oval(0, -17, 2.3, 3.3, glint, bronze, 0.8);
        },
        (j * Math.PI * 2) / 13,
      );
    bead(0, 0, 7.7, "#e29c3e");
    for (let i = 0; i < 6; i++)
      at(0, 0, 1, () => bead(0, -9, 3.2, "#f5c55a"), (i * Math.PI) / 3);
  });
  c.restore();
}

export function ribbonKnot(c: Ctx, color: string) {
  const { path, at, bead, enamel, filigree, reflect } = ornament(c, color);
  c.save();
  c.lineJoin = c.lineCap = "round";

  // A cord is painted in passes so that its outer silk thread catches light.
  function cord(d: string, w: number) {
    path(d, "", "#583627", w + 3.2);
    path(d, "", gold, w + 1.6);
    path(d, "", color, w);
    c.save();
    c.translate(0.7, w * 0.26);
    path(d, "", shade, w * 0.33);
    c.translate(-1.5, -0.5 * w);
    path(d, "", light, w * 0.21);
    c.restore();
  }

  // Folded silk ends stream out behind the knot.
  reflect(() => {
    enamel(
      "M9 96 C4 140 43 122 60 146 Q72 164 93 156 L86 143 L90 128 C53 144 62 110 26 96Z",
      61,
      127,
      0,
      29,
    );
    path("M9 96 C4 140 43 122 60 146 Q40 116 33 115 L25 103Z", shade);
    path("M26 114 C49 109 62 151 87 135 Q67 150 56 136 Q34 119 26 114", light);
    path("M83 133 L80 144 L86 156 M81 134 L78 144 L84 156", "", gold, 1.6);
    path(
      "M52 119 C68 134 68 139 80 136 M56 139 Q66 153 84 152",
      "",
      glint,
      0.8,
    );
  });
  // Silk tassel with wrapped collar.
  cord("M0 104 L0 146", 9);
  enamel("M-9 152 Q-9 178 -22 209 Q0 218 22 209 Q9 179 9 152Z", -16, 0, 32, 0);
  reflect(() => {
    for (let j = 0; j < 5; j++) {
      const x = j * 1.8;
      path(
        `M${x} 156 Q${x + 1} 181 ${x * 2.7} ${213 - j * 0.8}`,
        "",
        j % 2 ? light : shade,
        1.1,
      );
    }
    path("M10 158 Q12 191 29 202 M12 164 Q19 195 24 198", "", color, 1.7);
  });
  bead(0, 139, 9.5, "#55a590");
  for (const y of [129, 149, 152, 155])
    filigree(`M-8 ${y} Q0 ${y - 2} 8 ${y}`, 2);

  cord("M0 60 C-42 33 -13 11 0 11 C13 11 42 33 0 60", 10);
  reflect(() => {
    cord("M18 72 C40 38 66 40 77 48 C93 60 89 94 49 90 L24 86", 16);
    cord("M23 77 Q67 77 64 105 C60 130 23 119 10 101", 12);
  });

  // Weave the middle in two directions and bring alternate crossings forward.
  at(
    0,
    83,
    1,
    () => {
      const bend =
        "M-27 -10 L27 -10 C46 -10 46 10 27 10 L-27 10 C-46 10 -46 -10 -27 -10Z";
      cord(bend, 15);
      at(0, 0, 1, () => cord(bend, 15), Math.PI / 2);
      path("M-23 -20 L0 -20 L0 0 L-23 0Z M23 20 L0 20 L0 0 L23 0Z");
      c.clip();
      cord(bend, 15);
    },
    Math.PI / 4,
  );
  c.restore();
}
