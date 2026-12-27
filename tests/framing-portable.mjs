// Run the actual user distribution in isolation. Replay a multi-layer picture
// followed by an ambiguous one; the second import must not change the first.
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { unzipSync, strFromU8 } from "fflate";
import { lookup, read, fingerprint, model } from "../studio/portrait/cache.mjs";
import { paths } from "../studio/understanding/records.mjs";
const fabric = process.argv.includes("--fabric");
const selection = fabric || process.argv.includes("--selection");
const version = fabric ? "1.1" : selection ? "1.0" : "0.9";
const dir = mkdtempSync(join(tmpdir(), "丹青工坊 " + version + "-"));
const files = unzipSync(
  readFileSync("web/danqing-studio-" + version + "-sol.zip"),
);
for (const [name, bytes] of Object.entries(files)) {
  const file = resolve(dir, name);
  assert(file.startsWith(dir + sep));
  assert(!name.includes("node_modules") && !name.startsWith("."));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}
const base = fabric
  ? "web/fabric/run-1/"
  : selection
    ? "web/selection/run-1/"
    : "web/framing/run-1/";
const rows = read(base + "results.json").rows;
const ids = ["L04", "A01"];
const folders = ids.map((id) =>
  String(rows.findIndex((r) => r.id === id) + 1).padStart(4, "0"),
);
const inputs = unzipSync(readFileSync(base + "browser/analysis.zip"), {
  filter: (e) => folders.some((f) => e.name === f + "/image.png"),
});
const records = paths(false);
const replies = {
  ...read(records.initial),
  ...read(records.verification),
  ...read(records.roles),
};
const { server } = await import(pathToFileURL(join(dir, "studio/vision.mjs")));
const secret = "local-dummy-token";
const hits = [];
const app = server({
  key: secret,
  send: async (url, init) => {
    const reply = lookup(replies, init.body);
    hits.push(!!reply);
    if (!reply) throw Error("Unrecorded request");
    return Response.json({
      model: reply.model,
      choices: [{ message: { content: reply.content } }],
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
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  // Managed Chromium can disallow file navigation. Load the exact unpacked
  // document in a blank tab without making a network request.
  await page.setContent(readFileSync(join(dir, "web/丹青工坊.html"), "utf8"));
  assert(!(await page.locator("#vision").isVisible()));
  assert((await page.title()).includes(version));
  assert(strFromU8(files["先读我.md"]).includes("丹青工坊 " + version));
  await page.goto("http://127.0.0.1:" + app.address().port);
  assert((await page.innerText("#vision")).includes(model));
  assert(!(await page.content()).includes(secret));
  await page.check("#ai");
  for (const [k, folder] of folders.entries()) {
    await page.setInputFiles("#files", {
      name: "原图.png",
      mimeType: "image/png",
      buffer: Buffer.from(inputs[folder + "/image.png"]),
    });
    await page.waitForFunction(
      (n) =>
        !document.querySelector("#export").disabled &&
        Number(document.querySelector("#done").textContent) === n,
      k + 1,
      { timeout: 120000 },
    );
  }
  assert.equal(await page.locator("#people details").count(), 2);
  const expected = selection ? 3 : 4;
  assert.equal(await page.locator(".dyes .with-frame").count(), expected);
  assert.equal(await page.locator(".dyes .source-sheet:visible").count(), 0);
  assert.equal(await page.innerText("#issues"), "1");
  if (fabric) {
    // Two files with the same name were both analysed above. Only an
    // actual byte-for-byte copy may skip the paid request.
    await page.setInputFiles("#files", {
      name: "同一张画，另存副本.png",
      mimeType: "image/png",
      buffer: Buffer.from(inputs[folders[0] + "/image.png"]),
    });
    await page.waitForFunction(
      () =>
        document.querySelector("#done").textContent === "3" &&
        !document.querySelector("#export").disabled,
    );
    assert.equal(hits.length, 3);
    assert.equal(await page.innerText("#issues"), "1");
    assert((await page.innerText("#art-0003")).includes("已跳过"));
  }
  const download = page.waitForEvent("download");
  await page.click("#export");
  const zip = readFileSync(await (await download).path());
  assert(!zip.includes(secret));
  const result = unzipSync(zip);
  const json = (path) => JSON.parse(strFromU8(result[path + ".json"]));
  const people = json("people");
  const [a, b] = people;
  if (fabric) {
    assert.equal(people.length, 3);
    assert.deepEqual(json("screening").counts, {
      ready: 1,
      held: 0,
      missing: 1,
      duplicate: 1,
    });
    assert.equal(json("screening").items[2].duplicateOf, "0001");
    assert.deepEqual(json("ready"), json("palette"));
    assert(!Object.keys(result).some((name) => name.startsWith("0003/")));
  }
  assert.equal(a.source, b.source);
  assert.equal(a.folder, "0001");
  assert.equal(b.folder, "0002");
  assert.equal(a.frames.length, 4);
  assert.equal(b.review, "角色判断不一致");
  assert(b.frames.every((f) => !f.file));
  assert.equal(json("palette").length, 1);
  assert.equal(json("alternates").length, expected - 1);
  if (selection) {
    assert.equal(json("palette")[0].garment.label, "长裙");
    assert.equal(
      json("palette")[0].color,
      rows.find((r) => r.id === "L04").items.find((p) => p.primary).color,
    );
    assert.deepEqual(
      json("alternates")
        .map((p) => p.garment.label)
        .sort(),
      ["上衣", "围裙"].sort(),
    );
    assert(!a.frames[3].file);
  }
  assert.equal(
    new Set(a.frames.map((f) => f.file).filter(Boolean)).size,
    expected,
  );
  for (const f of a.frames.filter((f) => f.file)) {
    assert(f.file.startsWith("0001/frames/"));
    assert(result[f.file].length > 0);
  }
  assert.notDeepEqual(a.frames[1].focus, a.frames[2].focus);
  if (fabric) {
    const saved = await page.evaluate(() => JSON.stringify(localStorage));
    assert(
      !saved.includes(secret) &&
        !/base64|data:image|原图\.png|https?:\/\//.test(saved),
    );
    assert.equal(
      Object.keys(JSON.parse(saved)).length,
      2,
      "只保存两次成功识别",
    );
    const reload = async () => {
      await page.reload();
      await page.check("#ai");
      assert(await page.isChecked("#reuse"));
    };
    const submit = async (images) => {
      await page.setInputFiles(
        "#files",
        images.map((folder, k) => ({
          name: "改名" + k + ".png",
          mimeType: "image/png",
          buffer: Buffer.from(inputs[folder + "/image.png"]),
        })),
      );
      await page.waitForFunction(
        () => !document.querySelector("#export").disabled,
        null,
        { timeout: 120000 },
      );
    };
    await reload();
    await submit(folders);
    assert.equal(hits.length, 3, "改文件名后不应重复调用识别");
    assert.equal((await page.innerText("#rows")).match(/本机沿用/g)?.length, 2);
    const again = page.waitForEvent("download");
    await page.click("#export");
    const reused = unzipSync(readFileSync(await (await again).path()));
    for (const kind of ["palette", "alternates", "people"]) {
      const clean = (list) =>
        list
          .slice(0, kind === "people" ? 2 : list.length)
          .map(({ source, ...p }) => p);
      assert.deepEqual(
        clean(JSON.parse(strFromU8(reused[kind + ".json"]))),
        clean(json(kind)),
      );
    }
    for (const name in result)
      if (name.endsWith(".png")) assert.deepEqual(reused[name], result[name]);
    await page.evaluate(() =>
      localStorage.setItem("other-application", "preserve"),
    );
    await reload();
    await page.uncheck("#reuse");
    await submit(folders.slice(0, 1));
    assert.equal(hits.length, 4, "手动关闭应重新识别");
    assert(!(await page.innerText("#rows")).includes("本机沿用"));
    await reload();
    page.once("dialog", (dialog) => dialog.accept());
    await page.click("#forget");
    assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), {
      "other-application": "preserve",
    });
    await submit(folders.slice(0, 1));
    assert.equal(hits.length, 5, "清除记录后应重新识别");
  }
  const local = join(dir, "report.html");
  writeFileSync(local, result["report.html"]);
  await page.goto("about:blank");
  await page.setContent(readFileSync(local, "utf8"));
  for (const text of ["围裙", "长裙"]) {
    const card = page.locator(".dyes a").filter({ hasText: text }).first();
    await card.click();
    assert(
      (
        await page.locator(".proof:visible .question").first().innerText()
      ).includes(text),
    );
  }
  assert(hits.every(Boolean));
  assert.equal(hits.length, fabric ? 5 : 3);
  assert.deepEqual(errors, []);
  console.log("可携版解压运行通过", {
    pages: people.length,
    requests: hits.length,
    files: a.frames.length,
    build: fingerprint(files["web/丹青工坊.html"]),
  });
} finally {
  await browser.close();
  app.close();
  rmSync(dir, { recursive: true, force: true });
}
