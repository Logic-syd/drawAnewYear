import { silkSheen, silkTones } from "./silk.ts";
import { brush, type Ctx } from "./brush.ts";

// Draw the fitting next to the reference, not over the sampled painting.
// Each piece occupies the same 200 × 222 design area as the original cloak.
const edge = "#88532b",
  gold = "#e9b65e",
  light = "#ffefbc",
  jade = "#287363",
  ink = "#212f43",
  red = "#ab3726",
  silk = "#fff6dc";
function embroidery(c: Ctx, color: string) {
  const b = brush(c);
  const tone = silkTones(color);
  const { path, oval, at } = b;
  function pair(fn: () => void) {
    for (const dir of [-1, 1]) {
      c.save();
      c.scale(dir, 1);
      fn();
      c.restore();
    }
  }
  function braid(d: string, w = 3, thread = gold) {
    path(d, "", edge, w + 1.3);
    path(d, "", thread, w);
    if (w > 1.5) path(d, "", light, 0.65);
  }
  function jewel(x: number, y: number, r: number, gem = jade) {
    oval(x, y, r, r, gem, edge, 2.4);
    oval(x, y, r, r, "", light, 1.15);
    oval(x - r * 0.28, y - r * 0.3, r * 0.26, r * 0.23, "#ffffffd0");
  }
  function damask(d: string, x: number, w: number, draw: () => void) {
    c.save();
    path(d, color, "#7e492d", 1.3);
    c.clip();
    silkSheen(
      c,
      tone,
      [x, 0, x + w, 0],
      [
        [0, -17],
        [0.11, 0],
        [0.19, 8],
        [0.21, 17],
        [0.24, 6],
        [0.33, -8],
        [0.43, 0],
        [0.55, 5],
        [0.66, -3],
        [0.77, 9],
        [0.85, -7],
        [0.87, -17],
        [0.9, -6],
        [1, 6],
      ],
    );
    draw();
    c.restore();
  }
  function cloud(x: number, y: number, k = 1) {
    at(x, y, k, () =>
      braid(
        "M-18 4 L-7 4 C-17 1 -11 -7 -6 -4 C-9 -12 6 -14 7 -6 C17 -9 18 2 10 2 L3 2 C-6 2 -4 -6 0 -5 C5 -4 3 0 1 -1 M-11 8 L11 8 M11 -3 L20 -3",
        1.15,
      ),
    );
  }
  function bloom(x: number, y: number, k = 1, petal = light) {
    at(x, y, k, () => {
      for (let j = 0; j < 5; j++)
        at(
          0,
          0,
          1,
          () =>
            path(
              "M0 1 Q-7 -2 -5 -7 Q-4 -10 0 -9 Q4 -10 5 -7 Q7 -3 0 1Z",
              petal,
              edge,
              0.76,
            ),
          (j * Math.PI * 2) / 5,
        );
      oval(0, 0, 2.6, 2.6, gold, edge, 0.8);
    });
  }
  function spray() {
    path(
      "M-2 0 Q11 -8 16 -18 Q20 -28 30 -39 M16 -18 Q20 -12 32 -14 M22 -29 L14 -34 M7 -6 L6 -16",
      "",
      edge,
      2.1,
    );
    path(
      "M-2 0 Q11 -8 16 -18 Q20 -28 30 -39 M16 -18 Q20 -12 32 -14 M22 -29 L14 -34 M7 -6 L6 -16",
      "",
      gold,
      0.94,
    );
    path(
      "M12 -12 Q3 -12 0 -21 Q8 -20 12 -12 M18 -17 Q23 -25 32 -24 Q27 -17 18 -17 M21 -28 Q15 -33 17 -43 Q23 -39 21 -28 M26 -34 Q33 -41 40 -38 Q32 -32 26 -34",
      jade,
      light,
      0.76,
    );
    bloom(12, -29, 0.72, "#f7ac8e");
    bloom(31, -16, 0.62);
    bloom(28, -37, 0.53);
    bloom(10, -7, 0.42, "#f88e78");
  }
  function pendant(x: number, y: number, k: number) {
    at(x, y, k, () => {
      braid("M0 0 L0 21", 1.7);
      path("M0 20 Q-6 32 -4 44 L5 41 Q5 29 0 20Z", red, edge, 1);
      path("M-1 27 L-2 40 M1 26 L3 38", "", gold, 0.9);
      jewel(0, 9, 3.8);
      oval(0, 21, 3.4, 2.5, gold, edge, 0.8);
    });
  }
  function hanger(y = 0) {
    at(0, y, 1, () => {
      braid("M-6 11 C-6 1 9 2 7 11 Q6 15 0 18 L0 28", 2.5);
      path(
        "M-58 45 Q-22 26 0 21 Q22 26 58 45 L54 51 Q0 32 -54 51Z",
        "#713721",
        gold,
        1.3,
      );
    });
  }
  return {
    ...b,
    pair,
    braid,
    jewel,
    damask,
    tone,
    cloud,
    bloom,
    spray,
    pendant,
    hanger,
  };
}

type Style =
  | "imperial"
  | "court"
  | "cloud"
  | "badge"
  | "vine"
  | "fur"
  | "jade"
  | "side"
  | "cross"
  | "wrap"
  | "vest"
  | "blossom";
function coat(c: Ctx, color: string, style: Style) {
  const {
    path,
    oval,
    box,
    pair,
    at,
    braid,
    jewel,
    damask,
    tone,
    cloud,
    bloom,
    spray,
    pendant,
    hanger,
  } = embroidery(c, color);
  const royal =
    style === "court" ||
    style === "cloud" ||
    style === "imperial" ||
    style === "badge";
  const crossed = style === "cross" || style === "wrap";
  const vest = style === "vest";
  const short = style === "wrap" || style === "blossom";
  const trim = royal
    ? ink
    : style === "jade"
      ? jade
      : style === "vine"
        ? "#75312b"
        : style === "blossom"
          ? silk
          : style === "side"
            ? "#414355"
            : "#a04536";
  c.save();
  oval(0, short ? 197 : 214, 74, 5, "#04191951");
  if (short) {
    c.translate(0, 8);
    c.scale(1, 0.96);
  }
  hanger();
  // Back collar and exposed inner robe.
  path("M-20 30 Q0 18 20 30 L29 82 L0 123 L-29 82Z", trim, gold, 1);
  path("M-16 31 L0 42 L16 31 L9 71 L0 78 L-11 66Z", silk, edge, 1);
  if (!vest)
    pair(() => {
      const sleeve = royal
        ? "M31 37 Q53 35 64 48 L99 113 Q88 128 65 134 L28 82Z"
        : crossed
          ? "M24 37 Q52 34 61 47 C77 70 76 89 99 128 Q91 169 56 177 Q43 143 37 96 L27 82Z"
          : "M22 33 Q58 34 63 48 L98 125 Q89 142 55 146 L32 93Z";
      const cuff = royal
        ? "M59 118 Q84 113 94 99"
        : crossed
          ? "M51 159 Q83 151 94 114"
          : "M50 128 Q79 124 92 107";
      damask(sleeve, 34, 65, () => {
        path(
          "M31 63 Q58 109 88 122 Q45 114 31 63 M34 51 Q54 46 66 64 Q50 58 34 51",
          tone(-16),
        );
        path("M59 50 Q67 92 87 118 Q62 100 59 50", tone(17));
        path(
          "M47 54 Q51 83 77 103 M50 120 Q66 123 75 110",
          "",
          "#62362744",
          1.1,
        );
        path(cuff + " L111 160 L49 192Z", trim);
        braid(cuff, 2.4);
        at(0, 9, 1, () => braid(cuff, 1.25));
        if (royal) cloud(68, 86, 0.74);
        else if (style === "blossom" || style === "vine")
          at(54, 118, 0.77, spray, 0.18);
        else bloom(70, 102, 0.6, light);
      });
      const end = royal
        ? "M64 133 Q87 128 99 113"
        : crossed
          ? "M56 177 Q91 169 99 128"
          : "M55 146 Q89 142 98 125";
      braid(end, 2);
    });
  const body = vest
    ? "M-16 29 L-48 38 Q-30 82 -39 99 Q-37 148 -54 196 L-6 205 L0 197 L6 205 L54 196 Q37 148 39 99 Q30 82 48 38 L16 29 Q0 62 -16 29Z"
    : short
      ? "M-17 28 L-47 41 Q-35 77 -37 98 L-56 171 Q-20 186 0 181 Q23 186 56 171 L37 98 Q35 77 47 41 L17 28 L0 57Z"
      : "M-18 28 L-46 39 Q-35 66 -37 98 Q-39 130 -64 196 Q0 218 64 196 Q39 130 37 98 Q35 66 46 39 L18 28 Q0 46 -18 28Z";
  const hem = short
    ? "M-55 165 Q-21 179 0 174 Q22 179 55 165"
    : vest
      ? "M-54 189 L0 198 L54 189"
      : "M-63 190 Q0 211 63 190";
  damask(body, -58, 116, () => {
    pair(() => {
      path(
        "M38 43 Q22 117 45 212 L26 215 Q21 97 38 43 M21 94 Q15 126 11 208 L2 209Z",
        tone(-8),
      );
      path(
        "M35 104 Q38 165 51 203 L42 204Z M24 103 Q17 165 26 210 L18 210Z",
        tone(10),
      );
      path(
        "M34 110 Q30 145 38 191 M24 113 Q20 162 25 204",
        "",
        "#76362a33",
        0.86,
      );
      if (royal) {
        cloud(26, 113, 0.61);
        if (style !== "badge") {
          oval(26, 150, 18, 18, "#67362317", gold, 1.6);
          oval(26, 150, 15.2, 15.2, "", edge, 0.8);
          at(26, 150, 1, () => {
            for (let j = 0; j < 8; j++)
              at(
                0,
                0,
                1,
                () => path("M0 -7 Q-4 -7 0 -14 Q4 -7 0 -7", gold, edge, 0.5),
                (j * Math.PI) / 4,
              );
            bloom(0, 0, 0.7, light);
          });
        }
        cloud(36, 182, 0.68);
      } else {
        const y = short ? 163 : 189;
        at(10, y, 0.98, spray, -0.04);
        if (style === "vine" || style === "blossom")
          at(13, y - 44, 0.6, spray, -0.26);
      }
    });
    path(hem + " L85 227 L-85 227Z", trim);
    braid(hem, 1.8);
    at(0, 5, 1, () => braid(hem, 1.1));
    if (vest) {
      pair(() => braid("M48 38 Q30 82 39 99", 5));
    }
  });
  if (crossed || short) {
    for (const d of ["M17 29 L1 58", "M-17 29 Q-8 62 37 98"]) {
      braid(d, 9);
      path(d, "", silk, 6);
      path(d, "", trim, 2.2);
    }
    const belt = "M-37 97 Q0 106 37 97 L39 112 Q0 121 -39 112Z";
    path(belt, trim, edge, 1.2);
    braid("M-37 98 Q0 107 37 98 M-39 112 Q0 121 39 112", 1.4);
    jewel(17, 107, 6);
    pendant(17, 113, 0.98);
    bloom(-23, 77, 0.61, "#f4b599");
  } else {
    const seam =
      royal || vest
        ? "M0 46 L0 204"
        : "M-2 46 Q28 49 37 81 L37 99 Q38 138 61 196";
    braid(seam, vest ? 5 : 3);
    path(seam, "", trim, vest ? 2.8 : 1);
    if (style === "fur") {
      pair(() =>
        path(
          "M17 25 Q39 24 48 43 Q38 61 25 56 L23 59 Q7 58 -1 49 Q15 39 17 25Z",
          "#fff8df",
          "#bf8854",
          1.3,
        ),
      );
    } else {
      const collar = vest ? "M-16 30 Q0 63 16 30" : "M-18 28 Q0 59 18 28";
      braid(collar, 10);
      path(collar, "", trim, 7);
      path(collar, "", gold, 1);
    }
    if (!royal) {
      if (vest)
        for (const y of [59, 76, 93, 110, 127]) {
          braid("M-9 " + y + " L9 " + y, 2);
          jewel(0, y, 2.9, jade);
        }
      else {
        for (const [x, y] of [
          [15, 52],
          [29, 64],
          [35, 80],
        ])
          jewel(x, y, 2.7, light);
        at(-27, 93, 0.7, spray);
        pendant(32, 85, 0.84);
      }
    }
    jewel(0, 47, 5);
  }
  if (royal) {
    if (style === "court" || style === "cloud") {
      // Embroidered shoulder cape and scalloped gold edge.
      pair(() => {
        const cape =
          "M16 25 Q55 30 77 63 Q65 62 57 70 Q41 66 38 76 Q23 73 18 80 L0 60 L0 47 Q16 43 16 25Z";
        path(cape, style === "cloud" ? "#7f3225" : ink, edge, 2.4);
        path(cape, "", gold, 1.3);
        cloud(36, 52, 0.88);
        jewel(22, 65, 3);
        jewel(56, 58, 2.5);
      });
    }
    if (style === "badge") {
      box(-24, 58, 48, 48, 1, "#63432f", light, 1.5);
      box(-21, 61, 42, 42, 0, "#29444a", gold, 1);
      oval(12, 69, 4.2, 4.2, red, gold, 0.75);
      path(
        "M7 85 Q23 94 13 94 Q5 91 -7 90 L-17 96 L-11 84 Q-17 80 -19 71 Q-6 71 0 84 Q10 83 7 76 Q4 70 0 74 Q11 62 11 76Z",
        silk,
        gold,
        1,
      );
      path(
        "M-12 75 L-3 84 M-15 80 L-5 86 M-16 99 Q-5 90 2 96 Q9 100 19 96",
        "",
        gold,
        1.3,
      );
    } else {
      pair(() => {
        for (let j = 0; j < 20; j++) {
          const a = (Math.PI * 0.5 * j) / 19;
          oval(
            23 * Math.cos(a),
            41 + 59 * Math.sin(a),
            1.85,
            1.85,
            j % 6 ? gold : red,
            edge,
            0.57,
          );
        }
      });
      pendant(0, 98, 0.78);
    }
  }
  c.restore();
}
function skirt(c: Ctx, color: string, flying: boolean) {
  const {
    path,
    oval,
    pair,
    at,
    braid,
    jewel,
    damask,
    tone,
    cloud,
    spray,
    pendant,
    hanger,
  } = embroidery(c, color);
  c.save();
  oval(0, 209, 78, 6, "#04191951");
  hanger(2);
  const sash = flying ? "#44857a" : "#a03329";
  if (flying)
    pair(() => {
      const scarf =
        "M24 45 C117 11 89 91 70 105 Q43 132 99 161 L85 160 L84 170 Q26 138 60 99 C92 51 84 35 24 56Z";
      path(scarf, sash, gold, 1.6);
      path("M42 45 C102 28 87 73 64 103 Q38 136 89 160", "", light, 1);
    });
  const piece =
    "M-39 41 Q-43 109 -82 185 Q-70 200 -55 194 Q-42 207 -28 201 Q-12 211 0 204 Q12 211 28 201 Q42 207 55 194 Q70 200 82 185 Q43 109 39 41Z";
  const hem =
    "M-80 177 Q-70 189 -54 185 Q-42 197 -27 192 Q-14 201 0 195 Q14 201 27 192 Q42 197 54 185 Q70 189 80 177";
  damask(piece, -80, 160, () => {
    pair(() => {
      for (let j = 0; j < 4; j++)
        at(10 * j, 0, 1, () => {
          c.transform(1, 0, 0.033 * j, 1, -1.7 * j, 0);
          path("M6 48 Q8 136 29 207 L11 214 Q6 140 6 48", tone(-7));
          path("M9 49 Q15 132 34 202 L28 208 Q8 126 9 49", tone(8));
          path("M6 48 Q8 136 29 207", "", tone(-24), 0.95);
        });
      at(8, 181, 1.25, spray, 0.13);
      cloud(27, 107, 0.66);
    });
    path(hem + " L90 220 L-90 220Z", sash);
    braid(hem, 2);
    at(0, 6, 1, () => braid(hem, 1.6));
  });
  path("M-41 35 Q0 43 41 35 L40 54 Q0 62 -40 54Z", sash, gold, 1.8);
  braid("M-41 40 Q0 48 41 40 M-40 50 Q0 58 40 50", 1.3);
  pair(() => {
    path(
      "M0 49 C52 12 41 68 0 49 Q21 65 34 133 L23 127 L18 130 Q15 76 0 49Z",
      sash,
      gold,
      1.25,
    );
    path("M7 48 Q39 32 26 47 Q24 49 7 48", "#58242885", light, 1);
  });
  jewel(0, 49, 7.6);
  pendant(0, 56, 1.16);
  c.restore();
}
export const seasonalPieces: Record<string, (c: Ctx, color: string) => void> = {
  pleats: (c, color) => skirt(c, color, false),
  ribbon: (c, color) => skirt(c, color, true),
};
for (const style of [
  "imperial",
  "court",
  "cloud",
  "badge",
  "vine",
  "fur",
  "jade",
  "side",
  "cross",
  "wrap",
  "vest",
  "blossom",
] as const) {
  seasonalPieces[style] = (ctx, color) => coat(ctx, color, style);
}
// Wide folded cuffs for the trouser questions in this batch.
seasonalPieces.trousers = function trousers(c: Ctx, color: string) {
  const {
    path,
    oval,
    pair,
    at,
    braid,
    jewel,
    damask,
    tone,
    cloud,
    bloom,
    pendant,
    hanger,
  } = embroidery(c, color);
  const trim = "#22483e",
    crimson = "#a03128";
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  oval(0, 211, 76, 5, "#04191951");
  hanger(-1);
  const silhouette =
    "M-43 43 Q-52 57 -53 75 C-55 99 -63 141 -72 185 Q-61 192 -39 195 Q-21 199 -12 195 L0 105 L12 195 Q21 199 39 195 Q61 192 72 185 C63 141 55 99 53 75 Q52 57 43 43Z";
  c.shadowColor = "#103730aa";
  c.shadowBlur = 6;
  c.shadowOffsetY = 3;
  path(silhouette, "#381e19", edge, 1);
  c.shadowColor = "transparent";
  damask(silhouette, -73, 146, () => {
    pair(() => {
      path(
        "M7 43 Q1 57 4 88 C5 119 20 154 12 203 L17 203 C22 175 11 131 13 103 Q8 67 15 43Z",
        tone(-9),
      );
      path(
        "M16 45 Q18 57 15 91 C14 133 25 147 24 193 L32 194 Q24 167 20 138 Q15 103 20 94 Q23 58 16 45Z",
        tone(9),
      );
      path(
        "M35 44 Q39 80 38 107 Q34 164 30 183 L39 186 Q44 164 42 110 Q40 66 44 43Z",
        tone(-8),
      );
      path(
        "M44 50 Q51 71 50 99 L58 185 L48 187 C52 147 40 122 44 50Z",
        tone(8),
      );
      path(
        "M22 47 Q12 59 10 69 Q20 58 33 47 M41 46 Q24 65 22 80 Q36 62 47 57",
        tone(-12),
      );
      path("M0 94 L1 105 Q16 93 23 72 Q13 87 0 94", tone(-13));
      path("M0 95 L1 104 Q10 91 18 86", tone(12));
      const hem = "M8 172 Q38 176 74 164";
      path(hem + " L74 204 L5 204Z", trim);
      braid(hem, 2.1);
      braid("M11 193 Q35 199 76 181", 2);
      path("M12 176 Q41 181 72 167", "", red, 1.3);
      braid("M13 160 Q17 132 15 109", 0.85);
      cloud(40, 128, 0.68);
      cloud(28, 85, 0.42);
      at(34, 186, 1, () => {
        bloom(-13, 0, 0.7);
        bloom(0, 0, 0.89, crimson);
        bloom(15, -3, 0.82);
        bloom(28, -6, 0.62, crimson);
      });
      braid("M45 51 Q54 110 64 169", 1.25);
      path("M16 168 Q44 170 69 162", "", light, 1.1);
    });
  });
  path("M-42 33 Q0 38 42 33 L46 52 Q4 57 -46 52Z", trim, edge, 1.6);
  braid("M-42 34 Q0 39 42 34 M-45 51 Q0 56 45 51", 1.75);
  path("M-43 42 Q0 49 43 42", "", crimson, 4);
  pair(() => {
    for (const x of [12, 25, 37]) bloom(x, 45 - x * 0.06, 0.66);
    at(0, 44, 0.72, () => {
      path(
        "M0 0 C38 -22 43 5 0 0 C22 10 18 27 25 44 L16 39 L11 45 Q14 18 0 0Z",
        crimson,
        gold,
        1.6,
      );
    });
  });
  pendant(0, 45, 0.89);
  jewel(0, 45, 6);
  c.restore();
};
