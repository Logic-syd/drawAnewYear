import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { questionSets, forms } from "./blind.mjs";
// Render the unmarked image at compact-screen size and 3x DPR. The rulers
// are outside the artwork. Nothing identifying the target is painted on it.
export async function render(tests, images, out) {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 1110 },
    });
    await page.route("**/*", (route) => route.abort());
    const templates = forms(tests);
    for (const [k, list] of questionSets(tests).entries()) {
      const dir = join(out, "set" + (k + 1));
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, "form.json"),
        JSON.stringify(templates[k], null, 2),
      );
      for (let start = 0; start < list.length; start += 6) {
        const group = list
          .slice(start, start + 6)
          .map((t) => ({ ...t.body, image: images.get(t.id).image }));
        await page.setContent(
          '<!doctype html><meta charset="utf-8"><style>body{margin:0}</style><canvas width="1200" height="1110"></canvas>',
        );
        await page.evaluate(
          async ({ group, start }) => {
            const c = document.querySelector("canvas").getContext("2d");
            c.fillStyle = "#f8f6f1";
            c.fillRect(0, 0, 1200, 1110);
            for (const [i, t] of group.entries()) {
              const img = new Image();
              img.src = t.image;
              await img.decode();
              const x = (i % 3) * 400,
                y = Math.floor(i / 3) * 555;
              c.textAlign = "center";
              c.fillStyle = "#142a25";
              c.font = "20px sans-serif";
              c.fillText(start + i + 1 + "　" + t.prompt, x + 200, y + 35, 380);
              const [a, b, w, h] = t.focus;
              const scaleX = img.width / t.size[0],
                scaleY = img.height / t.size[1];
              const X = x + Math.round((400 - t.width) / 2),
                Y = y + Math.round(295 - t.height / 2);
              c.drawImage(
                img,
                a * scaleX,
                b * scaleY,
                w * scaleX,
                h * scaleY,
                X,
                Y,
                t.width,
                t.height,
              );
              c.fillStyle = "#566963";
              c.font = "12px sans-serif";
              for (let j = 0; j <= 10; j++) {
                const u = X + (t.width * j) / 10,
                  v = Y + (t.height * j) / 10;
                c.fillRect(u, Y - 5, 1, 5);
                c.fillRect(u, Y + t.height, 1, 5);
                c.fillRect(X - 5, v, 5, 1);
                c.fillRect(X + t.width, v, 5, 1);
                if (j % 2 === 0) {
                  c.textAlign = "center";
                  c.fillText(j * 100, u, Y - 9);
                  c.fillText(j * 100, u, Y + t.height + 17);
                  c.textAlign = "right";
                  c.fillText(j * 100, X - 8, v + 4);
                  c.textAlign = "left";
                  c.fillText(j * 100, X + t.width + 8, v + 4);
                }
              }
            }
          },
          { group, start },
        );
        await page.screenshot({ path: join(dir, 1 + start / 6 + ".png") });
      }
    }
  } finally {
    await browser.close();
  }
}
