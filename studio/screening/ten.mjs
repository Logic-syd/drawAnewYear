// Development replay only. This module reads the user-supplied originals and
// the recordings. The decision code receives no expected answers or filenames.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { fingerprint, read } from "../portrait/cache.mjs";
import { sceneRequest } from "../vision.mjs";

const dir = new URL("../../tests/screening/ten/", import.meta.url);
export const fixture = (name) => read(new URL(name + ".json", dir));
// Five additional service trials exposed the homogeneous-group error.
// Their intact scene responses are only used by the repair regression.
export const challengeRounds = [38, 39, 40, 41, 42];
export const initial = [10, 11, 12, 13, 14];
export const post = [15, 16, 17];
const confirmPlan = fixture("confirm");
export const confirmation = confirmPlan.rounds;
const pressurePlan = fixture("pressure");
export const pressure = pressurePlan.rounds;
const supplement = fixture("finale");
export const additionalRounds = supplement.rounds;
const finalPlan = fixture("holdout");
export const finalRounds = finalPlan.rounds;
export const developmentRounds = [
  ...initial,
  ...post,
  ...confirmation,
  ...pressure,
];
export const rounds = [
  ...developmentRounds,
  ...additionalRounds,
  ...finalRounds,
];
export const metadata = () => {
  const base = fixture("images");
  return { ...base, images: base.images.concat(fixture("scaled")) };
};
const answers = () => ({
  ...fixture("recordings"),
  ...fixture("after"),
  ...fixture("validation"),
  ...fixture("stress"),
  ...fixture("fresh"),
  ...fixture("roundChecks"),
});
export const mode = (n) => {
  if (challengeRounds.includes(n))
    return ["base", "base", "base", "small", "medium"][
      challengeRounds.indexOf(n)
    ];
  assert(rounds.includes(n));
  if (finalRounds.includes(n)) return finalPlan.modes[finalRounds.indexOf(n)];
  if (additionalRounds.includes(n))
    return supplement.modes[additionalRounds.indexOf(n)];
  if (pressure.includes(n)) return pressurePlan.modes[pressure.indexOf(n)];
  if (confirmation.includes(n))
    return confirmPlan.modes[confirmation.indexOf(n)];
  return n === 12 ? "small" : n === 13 ? "medium" : "base";
};

export function verifyTen() {
  const manifest = readFileSync(new URL("inputs.sha256", dir), "utf8");
  for (const row of manifest.trim().split(/\r?\n/)) {
    const [hash, file] = row.split("  ");
    const text = readFileSync(new URL(file, dir), "utf8").replaceAll(
      "\r\n",
      "\n",
    );
    assert.equal(fingerprint(text), hash, file);
  }
  const { images, sources } = metadata();
  assert.equal(sources.length, 10);
  assert.equal(new Set(sources.map((t) => t.sha)).size, 10);
  assert.equal(images.length, 50);
  assert.equal(new Set(images.map((t) => t.pixels)).size, 50);
  const recordings = answers();
  const receipts = {
    ...fixture("lower").active,
    ...fixture("extraLower"),
    ...fixture("holdoutLower"),
  };
  for (const [i, t] of Object.entries(receipts)) {
    assert(rounds.includes(Number(i)));
    assert(
      images.some((m) => m.mode === mode(Number(i)) && m.pixels === t.pixels),
    );
    assert(/^[a-f0-9]{64}$/.test(t.key) && /^[a-f0-9]{64}$/.test(t.hash));
    assert.equal(t.reply.model, "gpt-6.1-sol");
    assert(t.reply.content);
  }
  assert.deepEqual(Object.keys(recordings).map(Number), rounds);
  for (const n of rounds) {
    const r = recordings[n];
    assert.equal(Object.keys(r.scene).length, 10);
    for (const v of [...Object.values(r.scene), ...Object.values(r.verify)]) {
      assert(v.model.startsWith("gpt-6.1-sol") && !v.error && v.content);
    }
  }
}

async function unpack({ payload, scales }) {
  const b64 = (arr) => {
    let text = "";
    for (let i = 0; i < arr.length; i += 32768)
      text += String.fromCharCode(...arr.subarray(i, i + 32768));
    return btoa(text);
  };
  const fit = (img, side, thumb = false) => {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = new OffscreenCanvas(
      Math.round(img.width * k),
      Math.round(img.height * k),
    );
    const ctx = c.getContext("2d", thumb ? {} : { willReadFrequently: true });
    if (!thumb) {
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return ctx;
  };
  const jpeg = (ctx, quality) =>
    ctx.canvas.convertToBlob({ type: "image/jpeg", quality });
  const pack = async (ctx) => {
    const { width: w, height: h } = ctx.canvas;
    const preview = await jpeg(fit(ctx.canvas, 960, true), 0.9);
    return {
      data: b64(ctx.getImageData(0, 0, w, h).data),
      preview: b64(new Uint8Array(await preview.arrayBuffer())),
    };
  };
  const image = await createImageBitmap(
    new Blob([Uint8Array.from(atob(payload), (b) => b.charCodeAt(0))], {
      type: "image/jpeg",
    }),
  );
  const base = fit(image, 1440);
  image.close();
  const scaled = async (size, q) => {
    const reduced = await createImageBitmap(
      await jpeg(fit(base.canvas, size), q),
    );
    const ctx = fit(reduced, size);
    reduced.close();
    return pack(ctx);
  };
  return {
    base: await pack(base),
    small: await scaled(720, 0.78),
    medium: await scaled(1080, 0.84),
    chat: await scaled(...scales.chat),
    mobile: await scaled(...scales.mobile),
  };
}

export async function restoreTen(browser, zip) {
  verifyTen();
  const meta = metadata();
  const data = readFileSync(zip);
  assert.equal(fingerprint(data), meta.zip, "需要妈妈的新衣新增十幅原图 ZIP");
  const raw = unzipSync(data);
  const recordings = answers();
  for (const [n, entry] of Object.entries({
    ...fixture("lower").active,
    ...fixture("extraLower"),
    ...fixture("holdoutLower"),
  })) {
    const row = recordings[n];
    row.construction = { [entry.pixels]: entry };
    row.lower = { [entry.key]: entry.reply };
  }
  const images = { base: [], small: [], medium: [], chat: [], mobile: [] };
  const page = await browser.newPage();
  try {
    for (const { file, sha, id } of meta.sources) {
      const image = raw[file];
      assert.equal(fingerprint(image), sha);
      const result = await page.evaluate(unpack, {
        payload: Buffer.from(image).toString("base64"),
        scales: pressurePlan.scales,
      });
      for (const [type, items] of Object.entries(images)) {
        const { size, preview, pixels } = meta.images.find(
          (t) => t.id === id && t.mode === type,
        );
        const [width, height] = size;
        const rgba = Buffer.from(result[type].data, "base64"),
          jpeg = Buffer.from(result[type].preview, "base64");
        assert.equal(
          fingerprint(rgba),
          pixels,
          id + " / " + type + " 底图像素变化",
        );
        assert.equal(
          fingerprint(jpeg),
          preview,
          id + " / " + type + " 请求缩略图变化",
        );
        assert.equal(rgba.length, width * height * 4);
        items.push({
          id,
          file,
          title: id,
          size,
          pixels,
          src: { width, height, data: rgba },
          body: sceneRequest(jpeg),
          image: "data:image/jpeg;base64," + jpeg.toString("base64"),
        });
      }
    }
  } finally {
    await page.close();
  }
  return (n) => {
    const extra = challengeRounds.indexOf(n);
    assert(rounds.includes(n) || extra >= 0);
    return {
      images: images[mode(n)],
      responses:
        extra < 0
          ? recordings[n]
          : fixture("challenge").captures[extra].responses,
      input: mode(n) === "base" ? zip : null,
    };
  };
}
