// Draw the installed game independently of the workshop projection.
import { build } from "esbuild";
export async function installOrderReader(page) {
  const script = (
    await build({
      entryPoints: ["src/cloak.ts"],
      bundle: true,
      format: "iife",
      globalName: "game",
      write: false,
    })
  ).outputFiles[0].text;
  await page.addScriptTag({ content: script });

  await page.evaluate(() => {
    function median(c, x, y, r) {
      const l = Math.floor(x - r),
        t = Math.floor(y - r),
        n = Math.ceil(2 * r + 2);
      const { data } = c.getImageData(l, t, n, n);
      const rgb = [[], [], []];
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          if (Math.hypot(l + i + 0.5 - x, t + j + 0.5 - y) > r) continue;
          const k = 4 * (i + n * j);
          if (!data[k + 3]) continue;
          for (let d = 0; d < 3; d++) rgb[d].push(data[k + d]);
        }
      return (
        "#" +
        rgb
          .map((v) => {
            v.sort((a, b) => a - b);
            return Math.round((v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2)
              .toString(16)
              .padStart(2, "0");
          })
          .join("")
          .toUpperCase()
      );
    }
    window.readOrder = (art, img, sizes) => {
      const part = art.parts[0];
      const c = document
        .createElement("canvas")
        .getContext("2d", { willReadFrequently: true });
      c.canvas.width = img.width;
      c.canvas.height = img.height;
      c.drawImage(img, 0, 0);
      const local = median(c, part.x + 0.5, part.y + 0.5, part.r);
      const arc = c.arc.bind(c);
      const rings = sizes.map(([width, height, d]) => {
        const k = Math.min((width - 36) / 350, (height - 12) / 790, 1.17);
        const h = Math.min(height - 519 * k, 420 * k),
          x = width / 2 - 175 * k,
          y = (height - h - 519 * k) / 2 + 64 * k;
        c.canvas.width = width * d;
        c.canvas.height = height * d;
        c.setTransform(d, 0, 0, d, 0, 0);
        c.lineJoin = "round";
        c.lineCap = "round";
        let ring;
        c.arc = (...a) => {
          if (a[2] === 8 && !ring) {
            const m = c.getTransform(),
              pt = m.transformPoint({ x: a[0], y: a[1] });
            ring = [pt.x, pt.y, Math.hypot(m.a, m.b) * 5.9];
          }
          return arc(...a);
        };
        game.displayOrder(
          c,
          img,
          art,
          x,
          y,
          350 * k,
          h,
          part.color,
          "妈妈验收 · " + part.name,
        );
        if (!ring || ring[0] >= (width * d) / 2) throw Error("未测到取色白圈");
        return median(c, ...ring);
      });
      c.canvas.width = 0;
      return { local, rings };
    };
  });
}
