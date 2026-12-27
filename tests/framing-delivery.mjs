// Final 0.9 gate. Read the downloaded ZIPs, not an in-memory simulation of
// the application. Unknown requests cannot leave the browser.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { unzipSync, strFromU8 } from "fflate";
import assert from "node:assert/strict";
import { sources } from "../studio/understanding/inputs.mjs";
import { references } from "../studio/understanding/reference.mjs";
import { fingerprint, read } from "../studio/portrait/cache.mjs";
import { checkInputs, compare } from "../studio/framing/audit.mjs";
import {
  measure,
  screens,
  protocol,
  ringMargin,
  validFocus,
} from "../studio/framing/metrics.mjs";
import { verifyRecords } from "../studio/framing/records.mjs";
import {
  makeTrials,
  forms,
  blindScore,
  jointScore,
} from "../studio/framing/blind.mjs";

const root = resolve(process.argv[2] || "web/framing");
const fabric = process.argv.includes("--fabric");
const selection = fabric || process.argv.includes("--selection");
const repeat = fabric && process.argv.includes("--repeat");
const supplement = repeat || (selection && process.argv.includes("--variants"));
const extraName = repeat ? "repeat" : "variants";
const oldRoot = selection ? resolve("web/framing") : root;
const gate = read(join(oldRoot, "results.json"));
const summary = selection ? read(join(root, "results.json")) : null;
const extra = supplement ? read(join(root, extraName, "results.json")) : null;
if (supplement)
  assert(
    extra.passed &&
      summary.selector === (fabric ? extra.fabricSelector : extra.selector),
  );
if (selection) assert(summary.passed);
verifyRecords();
assert.equal(gate.version, protocol.version);
assert(gate.passed);
const dirs = (selection ? [1, 2, 3] : [1, 2]).map((n) =>
  join(root, "run-" + n),
);
const rounds = dirs.map((d) => read(join(d, "results.json")));
if (supplement) {
  dirs.push(join(root, extraName));
  rounds.push(read(join(root, extraName, "candidates.json")));
}
const previous = selection
  ? [1, 2].map((n) => read(join(oldRoot, "run-" + n, "results.json")))
  : rounds;
checkInputs(previous);
const originals = sources("all");
const originalsById = new Map(originals.map((s) => [s.id, s]));
const extraCases = repeat
  ? new Map(
      (await import("../studio/fabric/protocol.mjs"))
        .choose(originals)
        .map((s) => [s.id, s]),
    )
  : supplement
    ? new Map(
        (await import("../studio/selection/variants.mjs"))
          .variants()
          .map((s) => [s.id, s]),
      )
    : null;
const images = new Map();
const exportsByRound = [];
const measurements = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const origin = "http://127.0.0.1:46221";
const assertNear = (a, b) =>
  assert(
    Number.isFinite(a) && Math.abs(a - b) <= 0.0051,
    "Expected " + b + ", got " + a,
  );

// Read back every pixel with the browser's PNG decoder. Hash directly
// against the corresponding rows of the independently frozen RGBA input.
function expectedPixels(src, [x, y, w, h]) {
  const hash = createHash("sha256");
  for (let j = y; j < y + h; j++) {
    const start = 4 * (j * src.width + x);
    hash.update(src.data.subarray(start, start + 4 * w));
  }
  return hash.digest("hex");
}
async function pixels(page, images) {
  const check = await page.evaluate(
    async (entries) => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const rows = [];
      for (const { file, localSample } of entries) {
        const res = await fetch("/" + file);
        if (!res.ok) throw Error(file);
        const bmp = await createImageBitmap(await res.blob());
        const w = (canvas.width = bmp.width),
          h = (canvas.height = bmp.height);
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const hex = (bytes) =>
          Array.from(new Uint8Array(bytes), (n) =>
            n.toString(16).padStart(2, "0"),
          ).join("");
        const raw = ctx.getImageData(0, 0, w, h).data;
        const sha = hex(await crypto.subtle.digest("SHA-256", raw));
        const [x, y] = localSample;
        const pos = 4 * (y * w + x);
        rows.push({
          file,
          w,
          h,
          sha,
          color: "#" + hex(raw.slice(pos, pos + 3)).toUpperCase(),
        });
      }
      return rows;
    },
    images.map(({ file, localSample }) => ({ file, localSample })),
  );
  for (const [k, row] of check.entries()) {
    const { file, w, h, sha, color } = images[k];
    assert.deepEqual(row, { file, w, h, sha, color }, file + " pixels");
  }
}

async function screenChecks(page, out, all, people) {
  const hardware = [];
  const views = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".costume")).map((box) => ({
      id: box.id,
      layers: Array.from(box.querySelectorAll(".proof .window"), (el) => [
        el.dataset.focus,
        el.getAttribute("aria-label"),
      ]),
    })),
  );
  assert.deepEqual(
    views,
    people.map((p) => ({
      id: "who-" + p.folder,
      layers: p.frames.map((f) => [f.focus.join(","), f.prompt]),
    })),
  );
  const cards = page.locator(".dyes .with-frame");
  assert.equal(await cards.count(), all.length);
  for (const [width, height] of [...protocol.phones, [1160, 860]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() =>
      document.querySelector("#palette").scrollIntoView(),
    );
    const results = await cards.evaluateAll((els) =>
      els.map((el) => {
        const a = el.closest("a"),
          im = el.querySelector(".print");
        const b = im.getBoundingClientRect(),
          style = getComputedStyle(im, "::after");
        const x = parseFloat(style.left),
          y = parseFloat(style.top);
        const margin = Math.min(x, y, b.width - x, b.height - y);
        const css = getComputedStyle(im);
        const [u, v] = css.backgroundSize.split(" ").map(parseFloat);
        return [
          a.hash,
          Number(a.dataset.layer),
          im.dataset.focus,
          im.getAttribute("aria-label"),
          getComputedStyle(im).backgroundImage.startsWith(
            'url("data:image/jpeg;base64,',
          ),
          style.display,
          margin - parseFloat(style.width) / 2,
          [
            x,
            y,
            b.width,
            b.height,
            u,
            v,
            parseFloat(css.backgroundPositionX),
            parseFloat(css.backgroundPositionY),
          ],
          im.classList.contains("sheet-" + a.hash.slice(5)),
        ];
      }),
    );
    let min = Infinity;
    for (const [j, r] of results.entries()) {
      const p = all[j];
      assert.deepEqual(r.slice(0, 5), [
        "#who-" + p.folder,
        p.garment.index + 1,
        p.focus.join(","),
        p.frame.prompt,
        true,
      ]);
      assert.notEqual(r[5], "none");
      assert(
        r[6] >= -0.05,
        "clipped marker " + width + " " + p.folder + " " + r[6],
      );
      // Project the original sample through the browser's computed CSS,
      // independently of the local marker coordinates supplied by the UI.
      const [x, y, w, h, us, vs, px, py] = r[7];
      const [W, H] = people.find((q) => q.folder === p.folder).size;
      const left = (w * (1 - us / 100) * px) / 100,
        top = (h * (1 - vs / 100) * py) / 100;
      const dx = left + (((w * us) / 100) * (p.sample[0] + 0.5)) / W - x,
        dy = top + (((h * vs) / 100) * (p.sample[1] + 0.5)) / H - y;
      assert(
        r[8] && Math.hypot(dx, dy) < 0.1,
        "misplaced sample " + width + " " + p.folder + " " + dx + "," + dy,
      );
      min = Math.min(min, r[6]);
    }
    await page.screenshot({
      path: join(out, "questions-" + width + ".jpg"),
      quality: 90,
    });
    await page.check("#hideMarkers");
    assert.equal(await page.locator(".dyes .answer:visible").count(), 0);
    assert(
      await cards.evaluateAll((els) =>
        els.every(
          (el) =>
            getComputedStyle(el.querySelector(".print"), "::after").display ===
            "none",
        ),
      ),
    );
    await page.check("#fullArt");
    assert.equal(
      await page.locator(".dyes .source-sheet:visible").count(),
      all.length,
    );
    assert.equal(await page.locator(".dyes .print:visible").count(), 0);
    assert.equal(await page.locator(".dyes .answer:visible").count(), 0);
    await page.screenshot({
      path: join(out, "overview-" + width + ".jpg"),
      quality: 90,
    });
    await page.uncheck("#fullArt");
    await page.uncheck("#hideMarkers");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    hardware.push({
      width,
      height,
      cards: results.length,
      minEdgeGap: +min.toFixed(2),
    });
  }
  return hardware;
}

function csvRow(row) {
  // The tool quotes every field, including file names containing commas.
  const cells = Array.from(row.matchAll(/(?:^|,)"((?:[^"]|"")*)"/g), (m) =>
    m[1].replaceAll('""', '"'),
  );
  assert.equal(cells.length, fabric ? 29 : 25);
  return cells;
}

async function checkRun(k) {
  const auxiliary = supplement && k === 3;
  const cases = auxiliary ? extraCases : originalsById;
  const dir = join(dirs[k], "browser");
  const zip = readFileSync(join(dir, "analysis.zip"));
  const browserCheck = read(join(dir, "check.json"));
  assert.equal(
    browserCheck.build,
    fingerprint(readFileSync("web/丹青工坊.html")),
    "工坊构建和本次回放不一致",
  );
  assert.equal(browserCheck.zip, fingerprint(zip), "ZIP 与本次回放不一致");
  assert(browserCheck.requests.every((r) => r.hit));
  const files = unzipSync(zip, {
    filter: (e) =>
      /\.json$|\.html$|questions\.csv$|\/(frames\/\d+|image)\.png$/.test(
        e.name,
      ),
  });
  const json = (path) => JSON.parse(strFromU8(files[path]));
  const people = json("people.json"),
    palette = json("palette.json"),
    alternates = json("alternates.json");
  const all = [...palette, ...alternates];
  if (auxiliary) {
    assert.equal(
      all.length,
      rounds[k].rows.flatMap((r) => r.items.filter((p) => p.usable)).length,
    );
    assert.equal(
      palette.length,
      rounds[k].rows.filter((r) => r.primary !== undefined).length,
    );
    assert.equal(
      extra.hash,
      fingerprint(readFileSync(join(dirs[k], "candidates.json"))),
    );
  } else if (selection) {
    assert.equal(all.length, summary.stats[k].usable);
    assert.equal(palette.length, summary.stats[k].primary);
    assert.equal(
      summary.series[k],
      fingerprint(readFileSync(join(dirs[k], "candidates.json"))),
    );
  }
  if (!selection) assert.equal(all.length, protocol.totals.markers);
  assert.equal(
    people.length,
    auxiliary ? cases.size : protocol.totals.paintings,
  );
  const csv = strFromU8(files["questions.csv"])
    .replace(/^\uFEFF/, "")
    .split("\r\n")
    .map(csvRow);
  if (fabric) {
    assert.deepEqual(csv[0].slice(25), [
      "批量筛选",
      "暂缓原因",
      "择色依据",
      "调整取色点",
    ]);
    assert.equal(
      browserCheck.readyZip,
      fingerprint(readFileSync(join(dir, "ready.zip"))),
    );
    const ready = json("ready.json");
    const screening = json("screening.json");
    assert.equal(browserCheck.ready, ready.length);
    assert.equal(screening.counts.ready, ready.length);
    assert.equal(screening.counts.duplicate, 0);
    assert.deepEqual(
      ready,
      palette.filter((p) => rounds[k].rows[Number(p.folder) - 1].ready),
    );
  }
  assert.equal(csv.length, all.length + 1);
  const report = strFromU8(files["report.html"]);
  assert.equal(browserCheck.report, fingerprint(files["report.html"]));
  const sheets = new Map(
    [
      ...report.matchAll(
        /\.sheet-(\d+)\{background-image:url\("data:image\/jpeg;base64,([A-Za-z0-9+/=]+)"\)/g,
      ),
    ].map((m) => [m[1], fingerprint(Buffer.from(m[2], "base64"))]),
  );
  assert.equal(sheets.size, people.length);
  const rows = rounds[k].rows;
  for (const [i, p] of people.entries()) {
    const row = rows[i],
      original = cases.get(row.id);
    assert.equal(p.source, original.file);
    assert.equal(
      sheets.get(p.folder),
      original.preview,
      row.id + " 960px JPEG",
    );
    if (!auxiliary) images.set(row.id, { preview: sheets.get(p.folder) });
    assert.deepEqual(p.size, row.size);
    assert.deepEqual(p.people, row.people);
    assert.deepEqual(p.regions, row.regions);
    assert.deepEqual(p.frames, json(p.folder + "/analysis.json").vision.frames);
    assert.equal(p.frames.length, p.regions.length);
    for (const [index, f] of p.frames.entries()) {
      const g = row.regions[index];
      assert.equal(f.index, index);
      assert.equal(f.owner, g.owner);
      assert.equal(f.prompt, g.wearer.cue + "身上的" + g.label);
      assert(validFocus(row.size, f.focus));
      if (selection) {
        const expected = { ...row.frames[index] };
        if (expected.file)
          expected.file =
            p.folder + expected.file.slice(expected.file.indexOf("/"));
        assert.deepEqual(f, expected, row.id + " 取景与离线不符");
      }
      const m = measure(row.size, f.focus, g.polygons, g.wearer.face);
      assertNear(f.areaPercent, m.fraction * 100);
      assertNear(f.displayArea, m.pixels);
      assert.equal(f.small, !m.pass);
      assert.equal(
        !!f.file,
        !!row.items.find((t) => t.garment.index === index)?.usable,
      );
      if (f.file)
        assert.equal(
          all.filter((t) => t.folder === p.folder && t.garment.index === index)
            .length,
          1,
        );
    }
  }
  const tests = [];
  for (const [j, p] of all.entries()) {
    const i = people.findIndex((r) => r.folder === p.folder);
    const f = people[i].frames[p.garment.index],
      row = rows[i],
      original = cases.get(row.id);
    assert.deepEqual(p.frame, f);
    assert.deepEqual(p.focus, f.focus);
    const [x, y, w, h] = f.focus;
    const goal = row.items.find((t) => t.garment.index === f.index);
    assert(goal.usable);
    for (const name of [
      "sample",
      "recipe",
      "color",
      "score",
      "mixed",
      "garment",
      "cloth",
      ...(fabric ? ["fabric"] : []),
    ])
      assert.deepEqual(p[name], goal[name]);
    assert.equal(goal.primary, j < palette.length);
    assert.equal(
      f.file,
      p.folder +
        (f.mode === "full"
          ? "/image.png"
          : "/frames/" + (f.index + 1) + ".png"),
    );
    assert.deepEqual(f.localSample, [p.sample[0] - x, p.sample[1] - y]);
    assert(!p.frame.warning && (!f.small || !goal.primary));
    const minimum = Math.min(
      ...screens.map((screen) =>
        ringMargin(row.size, f.focus, p.sample, screen),
      ),
    );
    assert(minimum >= protocol.minimums.markerMargin);
    assertNear(f.margin, minimum);
    const g = p.garment;
    assert.deepEqual(
      csv[j + 1],
      [
        p.folder,
        p.source,
        goal.primary ? "首选" : "备选",
        g.owner,
        g.wearer.cue,
        g.layer,
        g.label,
        g.tone,
        p.color,
        ...p.sample,
        p.recipe.length,
        p.score,
        p.recipe.join(" · "),
        f.prompt,
        f.mode === "full" ? "全画" : "局部",
        ...f.focus,
        ...f.localSample,
        f.file,
        f.areaPercent,
        f.small ? "衣物偏小" : "",
        ...(fabric
          ? [
              !goal.primary
                ? "备选"
                : goal.fabric.reasons.length
                  ? "暂缓"
                  : "推荐",
              goal.fabric.reasons.join("，"),
              goal.fabric.basis ?? "",
              goal.fabric.original ? "是" : "否",
            ]
          : []),
      ].map(String),
    );
    tests.push({
      file: f.file,
      localSample: f.localSample,
      w,
      h,
      color: p.color,
      sha: expectedPixels(original.src, f.focus),
    });
  }
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname.slice(1);
    if (url.origin !== origin || !files[name]) {
      errors.push("unexpected URL " + url.pathname);
      return route.abort();
    }
    return route.fulfill({
      contentType:
        name === "report.html" ? "text/html;charset=utf-8" : "image/png",
      body: Buffer.from(files[name]),
    });
  });
  await page.goto(origin + "/report.html");
  await pixels(page, tests);
  const hardware = await screenChecks(page, dir, all, people);
  await page.close();
  assert.deepEqual(errors, []);
  exportsByRound.push(people);
  const stats = {
    garments: people.flatMap((p) => p.frames).length,
    pictures: people.length,
    primary: palette.length,
    alternates: alternates.length,
    crop: all.filter((p) => p.frame.mode === "detail").length,
    full: all.filter((p) => p.frame.mode === "full").length,
    smallAlternates: alternates.filter((p) => p.frame.small).length,
    pixelVerified: tests.length,
    previews: sheets.size,
    hardware,
    report: fingerprint(files["report.html"]),
    zip: fingerprint(zip),
  };
  console.log("round", k + 1, stats);
  measurements.push(stats);
}
try {
  if (supplement) await checkRun(3);
  else {
    await checkRun(0);
    await checkRun(1);
    if (selection) await checkRun(2);
  }
} finally {
  await browser.close();
}

if (supplement) {
  const output = {
    version: extra.version,
    hash: extra.hash,
    passed: true,
    build: fingerprint(readFileSync("web/丹青工坊.html")),
    round: measurements[0],
  };
  writeFileSync(
    join(root, extraName, "delivery.json"),
    JSON.stringify(output, null, 2) + "\n",
  );
  console.log(
    "补充测试的独立 ZIP、预览与逐像素检查通过",
    output.round.garments,
    "件衣物",
  );
} else {
  // Feed actual exported rectangles back through the independent evaluator.
  // Use the prompts and preview bytes from the ZIPs for both sealed decks.
  // Only the two exact 0.9 visual inputs have sealed pointing votes. Check
  // their old markers using the sealed baseline, the new ones separately above.
  const frames = previous[0].rows.flatMap((_, i) =>
    exportsByRound.slice(0, 2).flatMap((data) => data[i].frames),
  );
  let n = 0;
  const actual = compare(previous, () => frames[n++].focus);
  assert.equal(n, frames.length);
  for (const [i, pair] of actual.pairs.entries())
    for (const [k, r] of pair.entries()) {
      for (const [j, target] of r.targets.entries()) {
        if (!target.prompt) continue;
        const index = previous[k].rows[i].targets[j].index;
        target.prompt = exportsByRound[k][i].frames[index].prompt;
      }
    }
  assert.deepEqual(actual, gate.after);
  const tests = makeTrials(actual, images);
  const decks = forms(tests).map((f) => f.deck);
  assert.deepEqual(decks, gate.deckHashes);
  const votes = [1, 2].map((i) => read("tests/framing/answer" + i + ".json"));
  const blind = blindScore(tests, votes, references());
  assert.deepEqual(blind, gate.blind);
  assert.deepEqual(jointScore(actual, blind), gate.joint);
  const output = {
    version: selection ? summary.version : protocol.version,
    passed: true,
    build: fingerprint(readFileSync("web/丹青工坊.html")),
    rounds: measurements,
    frames: measurements.reduce((total, row) => total + row.garments, 0),
    sealedFrames: n,
    deckHashes: decks,
    combined: gate.combined,
  };
  writeFileSync(
    join(root, "delivery.json"),
    JSON.stringify(output, null, 2) + "\n",
  );
  console.log("实际 ZIP、题面、指认与逐像素检查通过", output.frames, "件衣物");
}
