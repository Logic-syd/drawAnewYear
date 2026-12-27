// End-to-end replay, with the same server, worker and ZIP export as the download.
// Never read a real key. Unknown prompts and images fail instead of going online.
import { once } from "node:events";
import { png } from "../studio/selection/png.mjs";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { zipSync, unzipSync, strFromU8 } from "fflate";
import { propose } from "../studio/framing/propose.mjs";
import { server } from "../studio/vision.mjs";
import { sources } from "../studio/understanding/inputs.mjs";
import { recordings } from "../studio/selection/capture.mjs";
import { read, lookup, fingerprint, model } from "../studio/portrait/cache.mjs";

const dir = resolve(process.argv[2] || "web/understanding");
const fabric = process.argv.includes("--fabric");
const selection = fabric || process.argv.includes("--selection");
const results = read(join(dir, selection ? "candidates.json" : "results.json"));
const build = fingerprint(readFileSync("web/丹青工坊.html"));
const out = join(dir, "browser");
mkdirSync(out, { recursive: true });
const supplement = selection && results.run === 4;
const repeat = fabric && results.run === 5;
const cases = repeat
  ? (await import("../studio/fabric/protocol.mjs")).imagesFor(5)
  : supplement
    ? (await import("../studio/selection/variants.mjs")).variants()
    : sources(results.split);
const { scene: cache, verify: zoom } = repeat
  ? {
      scene: read("tests/fabric/live/scene.json"),
      verify: read("tests/fabric/live/verify.json"),
    }
  : supplement
    ? {
        scene: read("tests/selection/live/variants.json"),
        verify: read("tests/selection/live/variants-verify.json"),
      }
    : recordings(selection ? results.run : results.repeat ? 2 : 1);
const log = [],
  errors = [];
const temp = mkdtempSync(join(tmpdir(), "danqing-qa-"));
const key = "offline-check-without-secrets";
const app = server({
  key,
  send: async (url, init) => {
    const body = init.body,
      row = lookup(cache, body) || lookup(zoom, body);
    const step =
      JSON.parse(body).max_completion_tokens === 4800 ? "scene" : "review";
    const index = log.filter((a) => a.step === "scene").length;
    log.push({ step, hash: fingerprint(body), hit: !!row });
    if (step === "scene" && !(index % 5))
      console.log(index + 1, "/", cases.length);
    if (!row || row.error) {
      errors.push("unknown request " + index + " " + fingerprint(body));
      return new Response(null, { status: 400 });
    }
    return Response.json({
      model: row.model,
      choices: [{ message: { content: row.content } }],
    });
  },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const page = await browser.newPage({
    viewport: { width: 1160, height: 840 },
  });
  const origin = "http://127.0.0.1:" + app.address().port;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin);
  await page.check("#ai");
  assert((await page.innerText("#vision")).includes(model));
  const file = join(temp, "test.zip");
  const images = Object.fromEntries(cases.map((s) => [s.file, png(s.src)]));
  assert.equal(Object.keys(images).length, cases.length);
  writeFileSync(file, zipSync(images, { level: 0 }));
  await page.setInputFiles("#files", file);
  await page.waitForFunction(
    () => !document.querySelector("#export").disabled,
    null,
    { timeout: 600000 },
  );
  console.log(
    await page.innerText("#status"),
    "requests",
    log.length,
    "missing",
    errors,
  );
  assert.deepEqual(errors, []);
  assert.equal(log.filter((a) => a.step === "scene").length, cases.length);
  assert.equal(
    log.filter((a) => a.step === "review").length,
    results.usage.zoom.calls + results.usage.role.calls,
  );
  const N = (key) => results.rows.reduce((n, r) => n + r[key].length, 0);
  assert.equal(Number(await page.innerText("#regions")), N("people"));
  assert.equal(Number(await page.innerText("#pass")), N("regions"));
  if (fabric) {
    const stored = await page.evaluate(
      () =>
        Object.keys(localStorage).filter((k) =>
          k.startsWith("danqing/recognition/"),
        ).length,
    );
    assert.equal(stored, cases.length, "成功识别逐张记入本机记录");
    assert.equal(
      await page.innerText("#rows").then((t) => t.includes("本机沿用")),
      false,
      "首轮必须从空记录开始",
    );
  }
  assert.equal(await page.locator("#people details").count(), cases.length);
  await page.screenshot({ path: join(out, "studio.jpg") });
  const testAlternate = async () => {
    const candidate = page
      .locator(".dyes ol:nth-of-type(2) a[data-layer]")
      .first();
    const target = await candidate.getAttribute("href");
    const index = Number(await candidate.getAttribute("data-layer"));
    await candidate.click();
    const focus = page.locator(target);
    assert(await focus.isVisible());
    assert(await focus.locator("input").nth(index).isChecked());
    assert.equal(await focus.locator(".ring:visible").count(), 1);
    const preview = focus.locator(".proof:visible .window");
    assert(await preview.isVisible());
    assert.equal(
      await preview.getAttribute("data-focus"),
      await candidate.locator(".print").getAttribute("data-focus"),
    );
    assert.equal(
      await preview.getAttribute("aria-label"),
      await candidate.locator(".prompt").innerText(),
    );
    const image = focus.locator("img");
    await image.evaluate((img) => img.decode());
    assert.deepEqual(
      await image.boundingBox(),
      await focus.locator("svg:visible").boundingBox(),
    );
  };
  await testAlternate();
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(out, "studio-" + width + ".jpg") });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  }
  await page.setViewportSize({ width: 1160, height: 840 });
  let recommendedZip;
  const readyCount = results.rows.filter((r) => r.ready).length;
  async function checkFilter() {
    await page.check("#readyOnly");
    assert.equal(
      await page.locator(".dyes .with-frame:visible").count(),
      readyCount,
    );
    assert.equal(
      await page.locator('.dyes [data-status="held"]:visible').count(),
      0,
    );
    await page.check("#hideMarkers");
    assert.equal(await page.locator(".dyes .answer:visible").count(), 0);
    await page.uncheck("#hideMarkers");
    await page.uncheck("#readyOnly");
  }
  if (fabric) {
    assert.equal(
      await page.innerText("#screenSummary"),
      "推荐 " + readyCount + " 题",
    );
    await checkFilter();
    const saved = page.waitForEvent("download", { timeout: 120000 });
    await page.click("#exportReady");
    recommendedZip = readFileSync(await (await saved).path());
    assert(!recommendedZip.includes(key));
    if (process.argv.includes("--keep-zip"))
      writeFileSync(join(out, "ready.zip"), recommendedZip);
  }
  const solo = page.waitForEvent("download", { timeout: 120000 });
  await page.click("#report");
  const standalone = readFileSync(await (await solo).path());
  const download = page.waitForEvent("download", { timeout: 120000 });
  await page.click("#export");
  const zip = readFileSync(await (await download).path());
  assert(!zip.includes(key));
  if (process.argv.includes("--keep-zip"))
    writeFileSync(join(out, "analysis.zip"), zip);
  const files = unzipSync(zip, {
    filter: (e) => /\.json$|\.html$|questions\.csv$/.test(e.name),
  });
  assert.equal(
    fingerprint(standalone),
    fingerprint(files["report.html"]),
    "单独下载的报告与整批导出不符",
  );
  const json = (name) => JSON.parse(strFromU8(files[name]));
  const manifest = json("manifest.json"),
    people = json("people.json"),
    palette = json("palette.json"),
    alternates = json("alternates.json");
  assert.equal(manifest.length, cases.length);
  if (fabric) {
    const screening = json("screening.json");
    assert.equal(screening.counts.ready, readyCount);
    assert.equal(screening.counts.duplicate, 0);
    assert.equal(screening.items.length, cases.length);
    for (const [j, r] of results.rows.entries()) {
      const item = screening.items[j],
        first = r.items.find((p) => p.primary);
      assert.equal(item.source, cases[j].file);
      assert.equal(item.state, !first ? "missing" : r.ready ? "ready" : "held");
      if (first) assert.deepEqual(item.reasons, first.fabric.reasons);
    }
    const ready = palette.filter(
      (p) => results.rows[Number(p.folder) - 1].ready,
    );
    const copy = unzipSync(recommendedZip);
    assert.equal(ready.length, readyCount);
    assert.deepEqual(json("ready.json"), ready);
    assert.deepEqual(JSON.parse(strFromU8(copy["palette.json"])), ready);
    const paths = ready.map((p) => p.frame.file);
    assert.deepEqual(
      Object.keys(copy).sort(),
      [...paths, "palette.json", "questions.csv", "题目一览.html"].sort(),
    );
    const album = strFromU8(copy["题目一览.html"]);
    assert(!/<script\b|https?:\/\//i.test(album));
    assert.deepEqual(
      [...album.matchAll(/<img [^>]* src="([^"]+)"/g)].map((t) => t[1]),
      paths,
    );
    assert.deepEqual(
      [...album.matchAll(/<div class="key"><b>(#[a-fA-F0-9]{6})<\/b>/g)].map(
        (t) => t[1],
      ),
      ready.map((p) => p.color),
    );
    const originals = unzipSync(zip, { filter: (e) => paths.includes(e.name) });
    for (const path of paths)
      assert.equal(fingerprint(copy[path]), fingerprint(originals[path]));
    const csv = strFromU8(copy["questions.csv"]).split("\r\n");
    assert.equal(csv.length, readyCount + 1);
    for (const [j, p] of ready.entries())
      assert(csv[j + 1].includes('"' + p.frame.file + '"'));
    for (const name of ["ready.json", "screening.json"])
      writeFileSync(join(out, name), files[name]);
  }
  assert.equal(
    strFromU8(files["questions.csv"]).split("\r\n").length,
    palette.length + alternates.length + 1,
  );
  assert.equal(people.length, cases.length);
  assert.equal(
    palette.length,
    selection
      ? results.rows.filter((r) => r.primary !== undefined).length
      : results.groups[results.split].other.generated.count,
  );
  assert.equal(
    palette.length + alternates.length,
    results.rows.flatMap((r) => r.items.filter((p) => p.usable)).length,
  );
  for (const [i, s] of cases.entries()) {
    const row = results.rows[i],
      m = manifest[i];
    assert.equal(m.source, s.file);
    assert.equal(s.id, row.id);
    const { vision, swatches, studioVersion } = json(
      m.folder + "/analysis.json",
    );
    assert.equal(studioVersion, fabric ? "1.1" : selection ? "1.0" : "0.9");
    assert.equal(m.frames, row.regions.length);
    assert.deepEqual(vision.frames, people[i].frames);
    for (const [index, g] of row.regions.entries()) {
      const f = vision.frames[index];
      const pick = row.items.find((p) => p.garment.index === index);
      assert.equal(f.index, index);
      assert.equal(f.prompt, g.wearer.cue + "身上的" + g.label);
      assert.deepEqual(
        f.focus,
        propose({
          size: row.size,
          polygons: g.polygons,
          face: g.wearer.face,
          faces: row.people.map((p) => p.face),
          anchors: g.anchors,
          sample: selection
            ? (row.originalSamples[index] ?? undefined)
            : pick?.sample,
        }),
        s.id + " focus " + index,
      );
      if (selection) {
        const expected = { ...row.frames[index] };
        if (expected.file)
          expected.file =
            m.folder + expected.file.slice(expected.file.indexOf("/"));
        assert.deepEqual(f, expected, s.id + " full frame " + index);
      }
      assert.equal(!!f.file, !!pick?.usable);
      if (pick?.usable && pick.primary) assert(!f.small);
    }
    assert.equal(vision.model, model);
    assert.deepEqual(vision.people, row.people, s.id + " people");
    assert.deepEqual(vision.garments, row.regions, s.id + " garments");
    assert.deepEqual(people[i].people, row.people, s.id + " export people");
    assert.deepEqual(people[i].regions, row.regions, s.id + " export regions");
    assert.deepEqual(people[i].verification, vision.verification);
    assert.deepEqual(vision.verification?.verdicts, row.verification?.verdicts);
    assert.deepEqual(vision.verification?.ids, row.verification?.ids);
    assert.deepEqual(vision.verification?.roles, row.verification?.roles);
    assert.equal(swatches.length, row.items.length, s.id + " swatches");
    const compare = (p, q) => {
      assert.deepEqual(
        p.selectionFocus,
        selection ? q.selectionFocus : q.focus,
        s.id + " original selection",
      );
      assert.deepEqual(p.frame, vision.frames[q.garment.index]);
      assert.deepEqual(p.focus, p.frame.focus);
      assert.deepEqual(
        p.frame.localSample,
        p.sample.map((v, k) => v - p.focus[k]),
      );
      for (const prop of [
        "color",
        "sample",
        "mixed",
        "score",
        "passed",
        "recipe",
        "garment",
        "cloth",
        ...(fabric ? ["fabric"] : []),
      ])
        assert.deepEqual(p[prop], q[prop], s.id + " " + prop);
    };
    for (const [k, p] of swatches.entries()) compare(p, row.items[k]);
    for (const list of [palette, alternates]) {
      const actual = list.filter((p) => p.folder === m.folder);
      const expected = row.items.filter(
        (p) => p.usable && p.primary === (list === palette),
      );
      assert.equal(actual.length, expected.length);
      for (const p of actual) {
        const q = expected.find((e) => e.garment.index === p.garment.index);
        assert(q);
        compare(p, q);
      }
    }
  }
  for (const name of [
    "report.html",
    "manifest.json",
    "people.json",
    "palette.json",
    "alternates.json",
    "questions.csv",
  ])
    writeFileSync(join(out, name), files[name]);
  let reuse;
  if (fabric && results.run === 1) {
    const count = log.length;
    await page.reload();
    await page.check("#ai");
    await page.setInputFiles("#files", file);
    await page.waitForFunction(
      () => !document.querySelector("#export").disabled,
      null,
      { timeout: 600000 },
    );
    assert.equal(log.length, count, "重开浏览器后意外调用了模型");
    assert.equal(
      (await page.innerText("#rows")).match(/本机沿用/g)?.length,
      cases.length,
    );
    const resaved = page.waitForEvent("download", { timeout: 120000 });
    await page.click("#export");
    const repeated = readFileSync(await (await resaved).path());
    const compare = (buffer) => {
      const entries = unzipSync(buffer);
      return Object.fromEntries(
        Object.entries(entries).map(([name, value]) => [
          name,
          fingerprint(value),
        ]),
      );
    };
    const initial = compare(zip),
      cached = compare(repeated);
    assert.deepEqual(cached, initial, "同画沿用后有导出文件不同");
    reuse = {
      pictures: cases.length,
      requests: log.length - count,
      entries: Object.keys(initial).length,
      files: fingerprint(JSON.stringify(initial)),
      same: true,
    };
    console.log("整批重新导入的识别与导出已核对", reuse);
  }
  await page.route(origin + "/local-report", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: Buffer.from(files["report.html"]),
    }),
  );
  await page.goto(origin + "/local-report");
  if (fabric) await checkFilter();
  assert.equal(
    await page.locator(".costume .proof .window").count(),
    N("regions"),
  );
  assert.equal(
    await page.locator(".dyes .with-frame").count(),
    palette.length + alternates.length,
  );
  assert.equal(await page.locator(".scene-book details").count(), cases.length);
  for (const w of [1160, 375, 320]) {
    await page.setViewportSize({ width: w, height: 820 });
    await testAlternate();
    const figure = page.locator(".scene-book .costume").first();
    await figure.locator("label").first().click();
    assert.equal(
      await figure.locator(".pin:visible").count(),
      results.rows[0].people.length,
    );
    await figure.locator("label").nth(1).click();
    assert.equal(await figure.locator("svg:visible").count(), 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(out, "export-" + w + ".jpg") });
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    console.log("screen", w, width);
    assert(width <= w + 1);
  }
  assert.deepEqual(errors, []);
  assert.equal(
    build,
    fingerprint(readFileSync("web/丹青工坊.html")),
    "测试期间页面发生变化",
  );
  const passed = {
    build,
    zip: fingerprint(zip),
    report: fingerprint(files["report.html"]),
    pictures: cases.length,
    people: N("people"),
    garments: N("regions"),
    candidates: N("items"),
    primary: palette.length,
    ...(fabric
      ? { ready: readyCount, readyZip: fingerprint(recommendedZip) }
      : {}),
    alternates: alternates.length,
    requests: log,
    reuse,
  };
  writeFileSync(join(out, "check.json"), JSON.stringify(passed, null, 2));
  console.log({ ...passed, requests: log.length });
} finally {
  await browser.close();
  app.close();
  rmSync(temp, { recursive: true, force: true });
}
