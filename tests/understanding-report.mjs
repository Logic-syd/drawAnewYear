import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
const path = resolve(process.argv[2] || "web/understanding");
const read = (name) => readFileSync(join(path, name));
const results = JSON.parse(read("results.json"));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const out = join(path, "screens");
mkdirSync(out, { recursive: true });
try {
  const page = await browser.newPage();
  const errors = [],
    allowed = ["/report.html", "/blind.html", "/comparison.html"];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/*", (route) => {
    const name = new URL(route.request().url()).pathname;
    if (!allowed.includes(name)) {
      errors.push(name);
      return route.abort();
    }
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: read(name.slice(1)),
    });
  });
  const shot = (name) =>
    page.screenshot({ path: join(out, name + ".jpg"), quality: 90 });
  const narrow = async () =>
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  const sample =
    results.rows.find((r) => r.id === "L03") ??
    results.rows.find((r) => r.people.length > 1 && r.regions.length);
  const choices = [
    ["miss", (r) => !r.roles.full],
    ["choice", (r) => !r.first],
    ["stacked", (r) => r.targets.some((t) => t.layer !== null)],
    ["multi", (r) => r.persons.length > 1],
  ];
  for (const width of [1150, 375, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("http://local.test/report.html");
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot("report" + width);
    await narrow();
    assert.equal(
      await page.locator(".record:visible").count(),
      results.rows.length,
    );
    for (const [key, predicate] of choices) {
      await page.locator('button[data-view="' + key + '"]').click();
      assert.equal(
        await page.locator(".record:visible").count(),
        results.rows.filter(predicate).length,
      );
    }
    const a = page.locator("#pic-" + sample.id);
    await a.locator("summary").click();
    const image = a.locator("img");
    await image.evaluate((img) => img.decode());
    await a.locator(".compare").first().click();
    assert(await a.locator(".truth").isVisible());
    const img = await image.boundingBox(),
      overlay = await a.locator("svg.truth").boundingBox();
    assert.deepEqual(img, overlay);
    // The full-image element must not cover the model contour and wearer.
    const ordering = await a.locator(".costume").evaluate((el) => {
      const paper = el.querySelector("img").parentElement;
      const front = el.querySelector("input:checked+label+.ink");
      return {
        base: getComputedStyle(paper).zIndex,
        truth: getComputedStyle(el.querySelector(".truth")).zIndex,
        garment: front !== paper && !!front.querySelector("svg"),
      };
    });
    assert.equal(ordering.base, "auto");
    assert.equal(ordering.garment, true);
    assert(Number(ordering.truth) > 0);
    await narrow();
    await shot("case" + width);
    await a.locator(".clear-guide").click();
    assert.equal(await a.locator(".truth").count(), 0);
    await a.locator("label").first().click();
    assert.equal(await a.locator(".pin:visible").count(), sample.people.length);
    await a.locator("label").nth(1).click();
    assert.deepEqual(
      await a.locator("svg:visible").boundingBox(),
      await image.boundingBox(),
    );
    if (await page.locator(".list a").count()) {
      const link = page.locator(".list a").last();
      const target = await link.getAttribute("href");
      await link.click();
      await page.locator(target + "[open]").waitFor();
    }
    await narrow();
    console.log(width, "px 图文、筛选、画上叠看已核对");
  }
  if (existsSync(join(path, "comparison.html"))) {
    const comparison = JSON.parse(read("stability.json"));
    for (const width of [1150, 375, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("http://local.test/comparison.html");
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot("comparison" + width);
      await narrow();
      const distribution = page.locator("#role-groups");
      await distribution.locator("summary").click();
      assert.match(await distribution.innerText(), /81 人的角色分布/);
      assert.match(
        await distribution.innerText(),
        /女子 57 件、孩童 2 件、男子 0 件/,
      );
      assert.deepEqual(
        await distribution
          .locator("tbody tr")
          .evaluateAll((rows) =>
            rows.map((tr) =>
              [...tr.cells].map((td) => td.firstChild.textContent),
            ),
          ),
        [
          ["女子", "53 / 54", "54 / 54", "53 / 54"],
          ["孩童", "25 / 25", "25 / 25", "25 / 25"],
          ["男子", "0 / 1", "0 / 1", "0 / 1"],
        ],
      );
      await narrow();
      await distribution.locator("summary").click();
      const subjects = page.locator("#subjects");
      await subjects.locator("summary").click();
      assert.deepEqual(
        await subjects
          .locator("tbody tr")
          .evaluateAll((trs) =>
            trs.map((tr) =>
              [...tr.cells].slice(1).map((td) => td.firstChild.textContent),
            ),
          ),
        [
          ["43 / 45", "45 / 45", "43 / 45"],
          ["39 / 45", "42 / 45", "38 / 45"],
          ["35 / 45", "36 / 45", "33 / 45"],
        ],
      );
      const buttons = subjects.locator(".cases button");
      const ids = await buttons.evaluateAll((list) =>
        list.map((btn) => btn.dataset.id),
      );
      assert.equal(ids.length, 12);
      assert.equal(new Set(ids).size, ids.length);
      await narrow();
      await subjects.scrollIntoViewIfNeeded();
      await shot("subjects" + width);
      const jump = subjects.locator('[data-id="pic-L26"]');
      assert.equal(await jump.getAttribute("data-round"), "1");
      await jump.click();
      const opened = page.locator("#pic-L26[open]");
      await opened.waitFor();
      assert.match(await opened.locator(".subject").innerText(), /留在备选/);
      await subjects.locator("summary").click();
      await page.locator('.switch[data-round="0"]').click();
      assert(
        await page
          .locator("header")
          .innerText()
          .then((s) =>
            s.includes(
              comparison.groups.all.full.count +
                " / " +
                comparison.groups.all.full.total,
            ),
          ),
      );
      assert.equal(
        await page.locator(".record").count(),
        comparison.detail.length,
      );
      const visits = page.locator(".fault .visit");
      assert.equal(await visits.count(), 2 * comparison.misses.length);
      const sample =
        comparison.misses.find((r) => r.full[0] !== r.full[1]) ??
        comparison.misses[0];
      if (sample) {
        const id = "pic-" + sample.id;
        for (const round of [1, 0, 1]) {
          await page
            .locator(
              '.fault .visit[data-id="' + id + '"][data-round="' + round + '"]',
            )
            .click();
          const painting = page.locator("#" + id + "[open]");
          await painting.waitFor();
          assert.equal(
            await painting.getAttribute("data-miss"),
            String(+!sample.full[round]),
          );
          await painting.locator("img").evaluate((img) => img.decode());
          if (!(await painting.locator(".truth").count()))
            await painting.locator(".compare").first().click();
          assert(await painting.locator(".truth").isVisible());
          assert.deepEqual(
            await painting.locator(".truth").boundingBox(),
            await painting.locator("img").boundingBox(),
          );
          await narrow();
          await painting.locator(".clear-guide").click();
        }
        // The switch inside a case must retain this painting even when
        // both models supplied a different list of garments.
        for (const round of [0, 1]) {
          await page.locator("#" + id + " .round-visit button").click();
          const painting = page.locator("#" + id + "[open]");
          await painting.waitFor();
          assert.equal(
            await painting.getAttribute("data-miss"),
            String(+!sample.full[round]),
          );
          await painting.locator("img").evaluate((img) => img.decode());
          assert(
            (
              await painting.locator(".round-visit strong").innerText()
            ).includes(String(round + 1)),
          );
        }
      }
      for (const round of [0, 1]) {
        await page.locator('.switch[data-round="' + round + '"]').click();
        await page.locator('button[data-view="miss"]').click();
        assert.equal(
          await page.locator(".record:visible").count(),
          comparison.detail.filter((r) => !r.full[round]).length,
        );
        await page.locator('button[data-view="all"]').click();
        assert.equal(
          await page.locator('.record img[src^="data:image/jpeg"]').count(),
          comparison.detail.length,
        );
        await narrow();
      }
      console.log(width, "px 两轮切换、计数与失败案例复看已核对");
    }
  }
  if (results.human?.trials) {
    const deck = read("blind.html").toString("utf8");
    for (const keyword of [
      "polygons",
      "verdicts",
      "data-index=",
      "gpt-6.1-sol",
      "DANQING_API_KEY",
      "modelLabel",
      "score",
      "anchors",
      "sample",
      "data-layer=",
    ])
      assert(!deck.includes('"' + keyword + '"'), keyword);
    // Ephemeral local UI test. No files are submitted or counted as human votes.
    await page.goto("http://local.test/blind.html");
    await page.click("#go");
    await narrow();
    await page.click("#find");
    const colors = page.locator("#swatches button");
    assert.equal(await colors.count(), 5);
    await colors.nth(1).click();
    assert(await page.locator("#next").isDisabled());
    await colors.nth(3).click();
    await page.click("#next");
    if (await page.locator("#compare").isVisible())
      await page.click('[data-side="same"]');
    assert.equal(
      await page.locator("#count").innerText(),
      "1 / " + results.human.trials,
    );
    await page.reload();
    assert.equal(
      await page.locator("#count").innerText(),
      "1 / " + results.human.trials,
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
