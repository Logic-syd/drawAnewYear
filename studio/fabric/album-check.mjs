// Check the unpacked files using an in-memory origin, including rendered white-ring
// positions, without relying on what the HTML claims its coordinates are.
import assert from "node:assert/strict";
import { join } from "node:path";
import { strFromU8 } from "fflate";

export async function inspectAlbum(browser, files, out = null) {
  const prefix = files["新增画作/palette.json"]
    ? ["新增画作/", "同画备选/"]
    : [""];
  const targets = prefix.flatMap((dir) =>
    JSON.parse(strFromU8(files[dir + "palette.json"])).map((p) => ({
      ...p,
      src: dir + p.frame.file,
    })),
  );
  const html = "题目一览.html";
  assert(!/<script\b|https?:\/\//i.test(strFromU8(files[html])));
  // Managed Chromium disables file:// navigation. Fulfil only the HTML
  // and its local relative PNGs, preserving the actual ZIP's path names.
  const dir = new URL("http://127.0.0.1/丹青工坊 题图/");
  const errors = [];
  const page = await browser.newPage({
    viewport: { width: 1250, height: 910 },
  });
  try {
    const local = new Map();
    for (const name of [html, ...targets.map((t) => t.src)]) {
      assert(
        name === html ||
          /^(?:新增画作\/|同画备选\/)?\d+\/(?:frames\/\d+|image)\.png$/.test(
            name,
          ),
      );
      assert(files[name]?.length);
      local.set(new URL(name, dir).href, name);
    }
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (e) => {
      if (e.type() === "error") errors.push(e.text());
    });
    await page.route("**/*", (route) => {
      const name = local.get(route.request().url());
      if (!name) {
        errors.push(route.request().url());
        return route.abort();
      }
      return route.fulfill({
        contentType: name === html ? "text/html;charset=utf-8" : "image/png",
        body: Buffer.from(files[name]),
      });
    });
    await page.goto(new URL(html, dir).href, { timeout: 90000 });
    assert.equal(await page.locator("article").count(), targets.length);
    assert.equal(await page.locator("img").count(), targets.length);
    await page.evaluate(async () => {
      await Promise.all([...document.images].map((image) => image.decode()));
    });
    let worst = 0;
    for (const width of out ? [1250, 1024, 745, 375, 320] : [1250, 320]) {
      await page.setViewportSize({ width, height: width > 600 ? 910 : 730 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      const shown = await page.locator("article").evaluateAll((els) =>
        els.map((el) => {
          const img = el.querySelector("img"),
            rect = img.getBoundingClientRect();
          const svg = el.querySelector("svg"),
            b = svg.getBoundingClientRect();
          const rings = [...el.querySelectorAll("circle")].map((c) => {
            const position = new DOMPoint(
              c.cx.baseVal.value,
              c.cy.baseVal.value,
            ).matrixTransform(c.getScreenCTM());
            return [position.x - rect.x, position.y - rect.y];
          });
          return {
            id: el.dataset.question,
            path: img.getAttribute("src"),
            width: rect.width,
            height: rect.height,
            w: img.naturalWidth,
            h: img.naturalHeight,
            ask: el.querySelector(".ask").textContent,
            code: el.querySelector(".key b").textContent,
            rgb: getComputedStyle(el.querySelector(".dye")).backgroundColor,
            details: el.querySelector("details").textContent,
            rings,
            clipped:
              el.scrollWidth > el.clientWidth + 1 ||
              Math.abs(rect.width - b.width) > 0.5 ||
              Math.abs(rect.height - b.height) > 0.5,
          };
        }),
      );
      for (const [k, target] of targets.entries()) {
        const q = shown[k],
          f = target.frame;
        assert.equal(
          q.id,
          target.questionId ?? target.artworkId ?? target.folder,
        );
        assert.equal(q.path, target.src);
        assert(
          !q.clipped && q.width > 5 && q.height > 5,
          "画面裁切或横向溢出 " + q.id,
        );
        assert.deepEqual([q.w, q.h], f.focus.slice(2));
        assert.equal(q.code, target.color);
        assert.equal(q.ask, f.prompt);
        assert.equal(
          q.rgb,
          "rgb(" +
            target.color
              .slice(1)
              .match(/../g)
              .map((num) => parseInt(num, 16))
              .join(", ") +
            ")",
        );
        assert(
          q.details.includes(
            "轻点 " +
              target.recipe.length +
              " 笔，契合度 " +
              target.score +
              "%",
          ),
        );
        for (const ink of new Set(target.recipe))
          assert(
            q.details.includes(
              ink + " × " + target.recipe.filter((t) => t === ink).length,
            ),
          );
        const [x, y] = f.localSample;
        assert.equal(q.rings.length, 2);
        for (const [cx, cy] of q.rings)
          worst = Math.max(
            worst,
            Math.hypot(
              cx - ((x + 0.5) * q.width) / q.w,
              cy - ((y + 0.5) * q.height) / q.h,
            ),
          );
      }
      assert(worst < 0.5, "目录中白圈偏离取色点超过半像素 " + worst);
      if (out && width === 1250) {
        const style = await page.addStyleTag({
          content:
            "main input, main label, details{display:none!important}.row{margin-top:19px}",
        });
        await page.screenshot({
          path: join(out, "questions.jpg"),
          fullPage: true,
          quality: 94,
        });
        await style.evaluate((el) => el.remove());
      }
      if (out && width === 375)
        await page.screenshot({
          path: join(out, "album-375.jpg"),
          quality: 90,
        });
    }
    await page.locator("summary").first().click();
    assert(await page.locator("details p").first().isVisible());
    await page.check("#hide");
    assert.equal(await page.locator(".answer:visible").count(), 0);
    assert.equal(await page.locator("svg:visible").count(), targets.length);
    await page.check("#plain");
    assert.equal(await page.locator("svg:visible").count(), 0);
    assert.equal(await page.locator(".ask:visible").count(), targets.length);
    await page.uncheck("#hide");
    assert(await page.locator("details p").first().isVisible());
    assert.equal(await page.locator(".answer:visible").count(), targets.length);
    assert.deepEqual(errors, []);
    return {
      count: targets.length,
      maxDrift: Math.round(worst * 10000) / 10000,
    };
  } finally {
    await page.close();
  }
}
