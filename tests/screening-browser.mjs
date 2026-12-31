// Real browser uploads and downloads. Calls that do not exactly match the
// existing visual records must fail locally, never fall back to a live API.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync as bytes,
  writeFileSync as save,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { zipSync, unzipSync, strFromU8 } from "fflate";

import { lookup, fingerprint, model } from "../studio/portrait/cache.mjs";
import { png } from "../studio/selection/png.mjs";
import { analyzeBatch } from "../studio/strokeCheck.mjs";
import { checkPick } from "../studio/portrait/checks.mjs";
import {
  batch,
  validate,
  decide,
  visual,
  roleRepliesFor,
  brief,
  folds,
} from "../studio/screening/fixtures.mjs";
import { faithful } from "../studio/screening/adapter.ts";
import { recommended } from "../studio/fabric/select.ts";
import { write } from "../studio/selection/capture.mjs";

import {
  restoreTen,
  rounds as tenRounds,
  challengeRounds,
  additionalRounds,
  finalRounds,
  developmentRounds,
  post,
  confirmation,
  pressure,
} from "../studio/screening/ten.mjs";

const html = "web/丹青工坊.html";
const version = process.argv.includes("--screening12") ? "1.2" : "1.3";
const original = process.argv.indexOf("--original");
const only = process.argv.indexOf("--round");
const ten = process.argv.indexOf("--ten");
const groups = [
  ["--post", post],
  ["--roles", challengeRounds],
  ["--supplement", additionalRounds],
  ["--followup", [...finalRounds, ...additionalRounds]],
  ["--final", finalRounds],
  ["--development", developmentRounds],
  ["--confirm", confirmation],
  ["--pressure", pressure],
].filter(([flag]) => process.argv.includes(flag));
if (groups.length)
  assert(
    ten >= 0 && only < 0 && groups.length === 1,
    "追加复查、复验或压力测试仅用于十图，须单独指定",
  );
const series = process.argv.includes("--series");
if (series) assert(only < 0 && ten < 0, "--series 与 --round、--ten 分开使用");
const rounds =
  only >= 0
    ? [Number(process.argv[only + 1])]
    : ten >= 0
      ? (groups[0]?.[1] ??
        (process.argv.includes("--final-first")
          ? [
              10,
              ...finalRounds,
              ...additionalRounds,
              ...developmentRounds.filter((n) => n !== 10),
            ]
          : tenRounds))
      : series
        ? [0, 1, 2, 3, 4, 6]
        : [0, 1];
if (ten >= 0) {
  assert(
    process.argv[ten + 1] && !process.argv[ten + 1].startsWith("--"),
    "请提供新增十幅原图 ZIP",
  );
  assert(
    rounds.every((n) => tenRounds.includes(n) || challengeRounds.includes(n)),
    "请用 10 至 42 指定十图测试轮次",
  );
}
const out = resolve(ten >= 0 ? "web/screening/ten" : "web/screening/browser");
mkdirSync(out, { recursive: true });
const json = (files, name) => JSON.parse(strFromU8(files[name]));
// A near-neutral channel can round to -0. ZIP entries are JSON, which
// represents that value as 0. Keep non-finite numbers as hard failures.
const exportedChecks = (checks) =>
  JSON.parse(
    JSON.stringify(checks, (_, v) => {
      if (typeof v === "number") assert(Number.isFinite(v));
      return v;
    }),
  );
const key = "offline-screening-test";
const pageHash = fingerprint(bytes(html));
const legacy = "web/danqing-studio-1.1-sol.zip";
validate();
assert(bytes(html).includes("先筛画再出题"));
const temp = mkdtempSync(join(tmpdir(), "danqing-screen-"));
const portable = process.argv.includes("--portable");
async function loadServer() {
  if (!portable) return import("../studio/screening/service.mjs");
  const files = unzipSync(bytes("web/danqing-studio-" + version + "-sol.zip"));
  assert.equal(fingerprint(files[html]), pageHash);
  assert(strFromU8(files["先读我.md"]).includes("丹青工坊 " + version));
  for (const [name, content] of Object.entries(files)) {
    const path = resolve(temp, name);
    assert(
      path.startsWith(temp + sep) &&
        !name.startsWith(".") &&
        !name.startsWith("tests/"),
    );
    mkdirSync(dirname(path), { recursive: true });
    save(path, content);
  }
  return import(pathToFileURL(join(temp, "studio/screening/service.mjs")).href);
}
const { server } = await loadServer();
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const proofs = [];
function fileFor(name, files) {
  const path = join(temp, name + ".zip");
  save(path, zipSync(files, { level: 0 }));
  return path;
}
async function run(n, getBatch) {
  const { images, responses, input: supplied } = getBatch(n);
  const name = n ? "run" + n : "six";
  const cases = visual(images, responses);
  const roleReplies = roleRepliesFor(cases);
  const expected = new Map(
    cases.map((s) => [s.file, { ...s, decision: decide(s) }]),
  );
  assert.equal(expected.size, cases.length);
  const byID = new Map(cases.map((s) => [s.id, s]));
  const input =
    supplied ??
    (!n && original >= 0
      ? resolve(process.argv[original + 1])
      : fileFor(
          name,
          Object.fromEntries(images.map((s) => [s.file, png(s.src)])),
        ));
  if (!n && original >= 0)
    assert.equal(fingerprint(bytes(input)), responses.source);
  const raw = n ? null : unzipSync(bytes(input));
  const errors = [],
    requests = [];
  const app = server({
    key,
    send: async (url, { body }) => {
      const r =
        lookup(responses.scene, body) ||
        lookup(responses.verify, body) ||
        lookup(roleReplies, body) ||
        lookup(responses.lower ?? {}, body);
      const hash = fingerprint(body);
      requests.push(hash);
      if (!r || r.error) {
        errors.push(hash);
        return new Response(null, { status: 400 });
      }
      return Response.json({
        model: r.model,
        choices: [{ message: { content: r.content } }],
      });
    },
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const base = "http://127.0.0.1:" + app.address().port;
  const page = await browser.newPage({
    viewport: { width: 1160, height: 840 },
  });
  try {
    page.setDefaultTimeout(420000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", (route) =>
      route
        .request()
        .url()
        .startsWith(base + "/")
        ? route.continue()
        : route.abort(),
    );
    // Count actual second-stage jobs, not just the visible rows after rendering.
    await page.addInitScript(() => {
      window.jobs = [];
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (data, ...args) {
        if (data.kind === "frames") window.jobs.push(data.folder);
        return post.call(this, data, ...args);
      };
    });
    const load = async (path = "/") => {
      await page.goto(base + path);
      await page.check("#ai");
      assert((await page.innerText("#vision")).includes(model));
      assert(await page.isChecked("#reuse"));
    };
    async function upload(file, count) {
      await page.setInputFiles("#files", file);
      await page.waitForFunction(
        (count) =>
          !document.querySelector("#export").disabled &&
          document.querySelector("#done").innerText === String(count),
        count,
        { timeout: count > 24 ? 5400000 : 3600000 },
      );
      assert.deepEqual(errors, []);
    }
    async function download(sel) {
      const event = page.waitForEvent("download", { timeout: 360000 });
      await page.click(sel);
      const buf = bytes(await (await event).path());
      assert(!buf.includes(key));
      return buf;
    }
    console.log(name, "导入", cases.length);
    await load();
    await upload(input, cases.length);
    assert.equal(
      requests.filter((r) => Object.hasOwn(responses.scene, r)).length,
      cases.length,
    );
    if (!n)
      assert.deepEqual(
        requests.slice().sort(),
        [
          ...Object.keys(responses.scene),
          ...Object.keys(responses.verify),
        ].sort(),
      );
    assert.deepEqual(
      requests.filter((r) => Object.hasOwn(responses.lower ?? {}, r)).sort(),
      Object.keys(responses.lower ?? {}).sort(),
    );
    assert.deepEqual(
      requests.filter((r) => Object.hasOwn(roleReplies, r)).sort(),
      Object.keys(roleReplies).sort(),
      "额外角色复核须按预定图片和脸部位置恰好执行一次",
    );
    const count = requests.length;
    const keep = [...expected.values()].filter((s) => s.decision.keep);
    const skipped = cases.length - keep.length;
    assert.equal(Number(await page.innerText("#issues")), skipped);
    assert.equal(await page.locator("#people details").count(), cases.length);
    const all = await download("#export");
    const files = unzipSync(all);
    const list = json(files, "manifest.json");
    const screening = json(files, "screening.json");
    const lead = json(files, "palette.json");
    const alt = json(files, "alternates.json");
    const ready = json(files, "ready.json");
    const other = json(files, "shortlist.json");
    const people = json(files, "people.json");
    const questions = strFromU8(files["questions.csv"]).split(/\r?\n/);
    const selection = strFromU8(files["selection.csv"]).split(/\r?\n/);
    const allDyes = [...lead, ...alt];
    assert.equal(screening.version, version);
    assert.equal(screening.counts.skipped, skipped);
    assert.equal(screening.counts.duplicate, 0);
    assert.equal(questions.length, allDyes.length + 1);
    assert.equal(selection.length, list.length + 1);
    assert.equal(list.length, cases.length);
    assert.equal(people.length, list.length);
    assert.deepEqual(ready, lead.filter(recommended));
    assert.equal(ready.length, screening.counts.ready);
    const frames = await page.evaluate(() => window.jobs);
    assert.deepEqual(
      frames,
      list.filter((t) => t.selection?.keep).map((t) => t.folder),
    );
    assert.equal(frames.length, keep.length);
    assert.equal(
      (await page.innerText("#screenSummary")).trim(),
      "初筛入选 " + keep.length + " 幅　·　推荐 " + ready.length + " 题",
    );
    assert(
      (await page.innerText("#screenDetails")).includes(
        "跳过 " + skipped + " 幅",
      ),
    );
    const target = new Map();
    for (const [j, m] of list.entries()) {
      const s = expected.get(m.source);
      assert(s && m.folder, m.source);
      const v = json(files, m.folder + "/analysis.json");
      const row = screening.items[j],
        { checks, ...d } = s.decision;
      const { id, ...decision } = d;
      assert.equal(v.studioVersion, version);
      assert.equal(v.vision.model, model);
      assert.deepEqual(m.selection, decision, id);
      assert.deepEqual(row.selection, decision);
      assert.deepEqual(people[j].selection, decision);
      assert.deepEqual(v.vision.selection, decision);
      assert.deepEqual(v.vision.people, s.scene.people);
      assert.deepEqual(
        v.vision.garments.map((g) => g.screening),
        exportedChecks(checks),
        id,
      );
      assert(selection[j + 1].includes(decision.keep ? "入选" : "跳过"));
      if (!decision.keep) {
        assert.equal(row.state, "skipped");
        assert.equal(row.question, undefined);
        assert.equal(row.color, undefined);
        assert(!m.frames && !m.lead && !m.regions);
        assert.equal(v.vision.frames, undefined);
        assert.deepEqual(v.parts, []);
        assert.deepEqual(v.swatches, []);
        assert.deepEqual(json(files, m.folder + "/audit.json"), []);
        assert(
          ![...allDyes, ...other, ...ready].some((p) => p.folder === m.folder),
        );
        assert(!questions.some((q) => q.startsWith('"' + m.folder + '",')));
        assert.deepEqual(
          Object.keys(files)
            .filter((k) => k.startsWith(m.folder + "/"))
            .map((k) => k.split("/")[1])
            .sort(),
          ["analysis.json", "audit.json", "image.png", "preview.png"],
        );
        assert.equal(
          await page.locator("#who-" + m.folder + " .window").count(),
          0,
        );
        continue;
      }
      for (const f of v.vision.frames) {
        if (!decision.eligible.includes(f.index)) {
          assert(!f.file && !f.prompt && !f.localSample, id);
          assert(!files[m.folder + "/frames/" + (f.index + 1) + ".png"]);
        }
      }
      for (const p of v.swatches) {
        assert(decision.eligible.includes(p.garment.index));
        assert(faithful(v.vision.garments[p.garment.index], p.color));
      }
      for (const p of allDyes.filter((p) => p.folder === m.folder)) {
        const f = p.frame;
        assert(files[f.file] && f.prompt);
        assert(decision.eligible.includes(f.index));
        assert.deepEqual(p.garment.index, f.index);
        assert.equal(p.garment.wearer.kind, "女子");
        assert(!p.garment.wearer.disputed && !p.garment.excluded);
        assert.deepEqual(p.focus, f.focus);
        assert.deepEqual(
          f.localSample,
          p.sample.map((a, i) => a - f.focus[i]),
        );
        const [x, y, w, h] = f.focus;
        target.set(f.file, files[f.file]);
        proofs.push({ src: s.src, p, id: name + "/" + id });
        assert.deepEqual([x, y, w, h].every(Number.isInteger), true);
      }
    }
    if (!n) {
      for (const id of Object.keys(brief.userSkip))
        assert.equal(expected.get(byID.get(id).file).decision.keep, false);
      for (const id of Object.keys(brief.strongPositive))
        assert(
          ready.some(
            (p) =>
              p.source === byID.get(id).file &&
              p.garment.label === "外衣" &&
              p.garment.tone === "蓝",
          ),
        );
      for (const [id, ref] of Object.entries(folds.positive)) {
        const { src, file } = byID.get(id);
        const matches = allDyes.filter((p) => p.source === file);
        assert.equal(matches.length, 1, ref.description);
        const [p] = matches;
        assert(
          ready.some((c) => c.source === file && c.color === p.color),
          ref.description,
        );
        assert.equal(p.garment.label, ref.label);
        assert.equal(p.garment.tone, ref.tone);
        assert.equal(
          p.garment.wearer.face[0] < 500 ? "left" : "right",
          ref.side,
        );
        const x = (p.sample[0] + 0.5) / src.width,
          y = (p.sample[1] + 0.5) / src.height;
        // Independent, conservative ranges on the unmarked original: the
        // woman's bent sleeve or the two panels below her sash. The infant
        // wears a different green, and the skirt lies below these ranges.
        assert(
          (x > 0.14 && x < 0.35 && y > 0.345 && y < 0.47) ||
            (x > 0.145 && x < 0.42 && y > 0.51 && y < 0.75),
          ref.description,
        );
        const [r, g, b] = p.color
          .match(/[0-9a-f]{2}/gi)
          .map((t) => parseInt(t, 16));
        assert(
          g > r + 6 && g > b + 10 && g > 80 && g < 185,
          "应为中段的绿，排除白褶、红边和近黑阴影",
        );
        assert.equal(p.fabric.method, "folds");
        assert(
          p.fabric.hueCore >= 0.7 &&
            p.fabric.ring >= 0.55 &&
            p.fabric.exactRing >= 0.32,
        );
        assert.equal(p.fabric.overlap, 0);
      }
    }
    const metrics = {
      pageHash,
      portable,
      count,
      works: cases.length,
      kept: keep.length,
      frameJobs: frames.length,
      ...screening.counts,
      alternates: alt.length,
    };
    console.log(name, metrics);
    await page.route(base + "/proof/**", async (route) => {
      const file = new URL(route.request().url()).pathname.slice(7);
      const body = target.get(file);
      assert(body, file);
      await route.fulfill({
        contentType: "image/png",
        body: Buffer.from(body),
      });
    });
    await pixels(
      page,
      allDyes.map((p) => {
        const { file, focus, localSample } = p.frame;
        const src = expected.get(p.source).src;
        return {
          file,
          w: focus[2],
          h: focus[3],
          localSample,
          sha: expectedPixels(src, focus),
          color: p.color,
        };
      }),
    );
    if (ready.length) {
      await page.check("#readyOnly");
      assert.equal(
        await page.locator(".dyes .with-frame:visible").count(),
        ready.length,
      );
      await page.uncheck("#readyOnly");
      const small = await download("#exportReady");
      const short = unzipSync(small);
      assert(
        strFromU8(short["题目一览.html"]).includes("丹青工坊　" + version),
      );
      assert.deepEqual(json(short, "palette.json"), ready);
      assert.deepEqual(
        Object.keys(short).sort(),
        [
          "题目一览.html",
          "questions.csv",
          "palette.json",
          ...ready.map((p) => p.frame.file),
        ].sort(),
      );
      for (const p of ready)
        assert.equal(
          fingerprint(short[p.frame.file]),
          fingerprint(files[p.frame.file]),
        );
      if (!n) {
        const album = await browser.newPage({
          viewport: { width: 375, height: 815 },
        });
        try {
          await album.route("**/*", (route) => {
            const u = new URL(route.request().url());
            if (u.origin !== base) return route.abort();
            const k = decodeURIComponent(u.pathname.slice(1));
            assert(k in short, k);
            return route.fulfill({
              body: Buffer.from(short[k]),
              contentType: k.endsWith(".html")
                ? "text/html;charset=utf-8"
                : "image/png",
            });
          });
          await album.goto(base + "/题目一览.html");
          assert.equal(await album.locator("article").count(), ready.length);
          assert(
            await album.evaluate(() =>
              [...document.images].every((i) => i.naturalWidth && i.complete),
            ),
          );
          assert(
            await album.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth + 1,
            ),
          );
          await album.click("article summary");
          assert(
            (await album.innerText("article details")).includes(
              ready[0].score + "%",
            ),
          );
          await album.click("label[for=plain]");
          await album.click("label[for=hide]");
          assert.equal(
            await album.locator("article svg:visible,.answer:visible").count(),
            0,
          );
        } finally {
          await album.close();
        }
      }
      save(join(out, name + "-ready.zip"), small);
      metrics.readyZip = fingerprint(small);
    }
    save(join(out, name + "-screening.json"), files["screening.json"]);
    if (!n) {
      save(join(out, name + "-all.zip"), all);
      const report = await download("#report");
      assert.equal(fingerprint(report), fingerprint(files["report.html"]));
      await page.setViewportSize({ width: 375, height: 815 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await page.screenshot({ path: join(out, "six-phone.jpg"), quality: 90 });
      const [a, b] = Object.keys(brief.userSkip).map(
        (id) => raw[byID.get(id).file],
      );
      const [c] = Object.keys(brief.strongPositive).map(
        (id) => raw[byID.get(id).file],
      );
      assert(a && b && c);
      const rejected = fileFor("renamed", {
        "鲜艳蓝袍.jpg": a,
        "浅绿衣.jpg": b,
      });
      await load();
      await upload(rejected, 2);
      assert.equal(requests.length, count);
      assert.equal(await page.innerText("#issues"), "2");
      assert((await page.innerText("#rows")).includes("本机沿用"));
      assert((await page.innerText("#palette")).includes("已跳过"));
      assert(await page.isDisabled("#exportReady"));
      assert.deepEqual(await page.evaluate(() => window.jobs), []);
      const f = unzipSync(await download("#export"));
      for (const k of ["ready", "palette", "shortlist", "alternates"])
        assert.deepEqual(json(f, k + ".json"), []);
      assert.equal(json(f, "screening.json").counts.skipped, 2);
      // Keep an identical duplicate, corrupt file and a good renamed image distinct.
      await upload(
        fileFor("new", {
          "副本.jpg": a,
          "损坏.jpg": new Uint8Array([0, 2, 3]),
          "黑色朝服.jpg": c,
        }),
        5,
      );
      assert.equal(requests.length, count);
      const again = unzipSync(await download("#export"));
      assert.deepEqual(json(again, "screening.json").counts, {
        ready: 1,
        held: 0,
        skipped: 2,
        missing: 1,
        duplicate: 1,
      });
      assert.equal(
        json(again, "ready.json")[0].color,
        ready.find(
          (p) =>
            p.source === byID.get(Object.keys(brief.strongPositive)[0]).file,
        ).color,
      );
      assert.deepEqual(await page.evaluate(() => window.jobs), ["0005"]);
      assert(await page.isEnabled("#exportReady"));
      // The full 1.1 portable page, when present, must provide reusable records.
      if (existsSync(legacy)) {
        await page.evaluate(() => localStorage.clear());
        const previous = strFromU8(
          unzipSync(bytes(legacy))["web/丹青工坊.html"],
        )
          .replace('id="vision" hidden', 'id="vision"')
          .replace("__DANQING_MODEL__", model);
        await page.route(base + "/legacy", (r) =>
          r.fulfill({
            contentType: "text/html; charset=utf-8",
            body: previous,
          }),
        );
        await load("/legacy");
        await upload(rejected, 2);
        assert.equal(requests.length, count + 2);
        await load();
        await upload(rejected, 2);
        assert.equal(requests.length, count + 2);
        assert.equal(await page.innerText("#issues"), "2");
        assert((await page.innerText("#rows")).includes("本机沿用"));
        metrics.crossVersion = true;
      }
    }
    // A changed garment name must survive a second import without any
    // extra call. Reuse the same source bytes under an unrelated name.
    const revised = ready.find((p) => {
      const row = expected.get(p.source);
      const idx = p.garment.index;
      return (
        row.decision.checks[idx].construction &&
        row.scene.regions[idx].label !== p.garment.label
      );
    });
    if (revised) {
      const data = unzipSync(bytes(input))[revised.source];
      assert(data);
      const suffix = revised.source.slice(revised.source.lastIndexOf("."));
      await load();
      await upload(fileFor("cached-lower", { ["试题" + suffix]: data }), 1);
      assert.equal(requests.length, count);
      assert((await page.innerText("#rows")).includes("本机沿用"));
      const [copy] = json(
        unzipSync(await download("#exportReady")),
        "palette.json",
      );
      assert.deepEqual(copy.garment.label, revised.garment.label);
      assert.deepEqual(copy.color, revised.color);
      assert.deepEqual(copy.sample, revised.sample);
      metrics.correctedFromHistory = true;
    }
    assert.deepEqual(errors, []);
    write(join(out, name + ".json"), metrics);
  } finally {
    await page.close();
    app.close();
  }
}
try {
  const getBatch =
    ten >= 0
      ? await restoreTen(browser, resolve(process.argv[ten + 1]))
      : batch;
  for (const n of rounds) await run(n, getBatch);
  const proof =
    version === "1.3"
      ? await (await import("./screening/colour/replay.mjs")).replayWeb(proofs)
      : analyzeBatch(
          proofs.map(({ id, p }) => ({
            id,
            name: p.frame.prompt,
            color: p.color,
          })),
        );
  if (version === "1.2")
    for (const [i, { src, id, p }] of proofs.entries())
      assert.deepEqual(checkPick(src, p, proof.results[i]), [], id);
  console.log(
    "真实题图、像素和游戏配方",
    proofs.length,
    "通过。检查组合",
    proof.total,
    "开局",
    proof.early,
  );
  if (ten >= 0) {
    for (const n of rounds)
      write(join(out, "strokes-" + n + ".json"), {
        ...proof,
        results: proof.results.filter((t) => t.id.startsWith("run" + n + "/")),
      });
  } else if (series) {
    for (const n of rounds.filter(Boolean)) {
      const results = proof.results.filter(
        (t) =>
          t.id.startsWith("run" + n + "/") ||
          (n === 1 && t.id.startsWith("six/")),
      );
      write(join(out, "strokes-" + (n === 1 ? "0-1" : n) + ".json"), {
        ...proof,
        results,
      });
    }
  } else write(join(out, "strokes-" + rounds.join("-") + ".json"), proof);
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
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
        const res = await fetch("/proof/" + file);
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
