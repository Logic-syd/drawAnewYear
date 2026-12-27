// Separate from the four added paintings. These are exploratory second
// questions on an existing piece of art, never a new painting or a primary.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { read, fingerprint } from "../portrait/cache.mjs";
import { questions } from "./screen.ts";
import { near } from "./order.ts";
import { spacingCSV } from "./deck.mjs";
import { questionAlbum } from "./album.ts";
import { inspectAlbum } from "./album-check.mjs";
import { chromium } from "playwright-core";
import { out, series } from "./protocol.mjs";

export async function packExtras(
  accepted,
  primaryDeck,
  added,
  additions,
  large,
) {
  const dir = join(series(3), "browser");
  const study = accepted.alternatives;
  const manifest = read(join(dir, "manifest.json"));
  const alternates = read(join(dir, "alternates.json"));
  const entries = [];
  const primary = primaryDeck.concat(
    added.map((p) => ({ ...p, id: p.artworkId })),
  );
  for (const pair of study.pairs.filter((p) => p.accepted)) {
    assert(
      pair.ok &&
        pair.rounds.length === 4 &&
        pair.rounds.every((r) => r.ok && r.parts.every((p) => p.review.pass)),
    );
    const ref = pair.alternate,
      main = pair.rounds[2].parts.find((p) => p.primary);
    const live = primary.find((t) => t.id === pair.id);
    assert(live && live.color === main.color);
    const candidates = alternates.filter(
      (t) =>
        manifest[Number(t.folder) - 1].source === t.source &&
        t.color === ref.color &&
        t.frame.index === ref.index &&
        t.frame.prompt === ref.frame.prompt &&
        t.frame.file === t.folder + ref.frame.file.slice(pair.id.length),
    );
    assert.equal(candidates.length, 1, "备选与工坊导出不匹配 " + pair.title);
    const p = candidates[0];
    assert.deepEqual(p.sample, ref.sample);
    assert.deepEqual(p.recipe, ref.recipe);
    assert.deepEqual(p.frame.focus, ref.frame.focus);
    assert.equal(p.garment.owner, main.frame.owner);
    assert(
      !p.fabric.reasons.length &&
        p.score >= 99 &&
        p.recipe.length >= 7 &&
        p.recipe.length <= 20,
    );
    const item = {
      ...p,
      artworkId: pair.id,
      questionId: pair.id + "-alt-" + (ref.reference + 1),
      title: pair.title,
      label: ref.label,
      bothMain: pair.bothMain,
      otherPiece: {
        label: main.label,
        prompt: main.frame.prompt,
        color: main.color,
      },
      checks: pair.rounds.map((r, j) => {
        const alternative = r.parts.find((t) => t.reference === ref.reference);
        assert(alternative.review.pass);
        return {
          round: j + 1,
          clothing: alternative.label,
          color: alternative.color,
          focus: alternative.frame.focus,
          sample: alternative.sample,
          review: alternative.review,
        };
      }),
    };
    entries.push(item);
  }
  assert.equal(new Set(entries.map((t) => t.questionId)).size, entries.length);
  for (const item of entries)
    item.avoidAdjacent = primary
      .concat(entries)
      .filter(
        (t) =>
          t !== item &&
          ((t.artworkId ?? t.id) === item.artworkId || near(t, item).conflict),
      )
      .map((t) => t.questionId ?? t.id);
  assert.equal(large.size, primary.length + entries.length);
  for (const item of entries) {
    const target = large.targets.find((t) => t.id === item.questionId);
    assert(
      target &&
        target.color === item.color &&
        target.artworkId === item.artworkId,
    );
    assert.deepEqual(new Set(target.separateFrom), new Set(item.avoidAdjacent));
  }
  const bytes = readFileSync(join(dir, "analysis.zip"));
  assert.equal(fingerprint(bytes), accepted.series[2].delivery.zip);
  const paths = new Set(entries.map((p) => p.frame.file));
  const picks = unzipSync(bytes, { filter: (f) => paths.has(f.name) });
  assert.equal(Object.keys(picks).length, paths.size);
  picks["palette.json"] = strToU8(JSON.stringify(entries, null, 2));
  picks["questions.csv"] = questions([], entries, true);
  picks["rotation.json"] = strToU8(JSON.stringify(large, null, 2));
  picks["排题参考.csv"] = spacingCSV(large);
  picks["先读我.txt"] = strToU8(`丹青工坊 1.1 · 同画备选

${entries
  .map(
    (
      p,
      i,
    ) => `${i + 1}. 《${p.title}》　${p.otherPiece.label}之外，可另试${p.label}
   ${p.frame.prompt}　${p.color}　${p.recipe.length} 笔　${p.frame.file}`,
  )
  .join("\n\n")}

这里有 ${entries.length} 道探索性备选，来自 ${new Set(entries.map((p) => p.artworkId)).size} 幅已入选的画，不能重复计入新增画数。每道都用第三轮原图工坊的实际题图、位置和配方。各轮首选和备选按原始图像与衣物位置配对，四轮均核对过人物、衣物、颜色、题干和调色难度。

同一画的多题可以分别保留。使用 questionId 区分题目，不可按 artworkId 覆盖原题。avoidAdjacent 会标明同一画的其他题和近色题。bothMain 表示这两件在预标中都可作主衣物。其余为额外衣物，仅作备选。上线前应补齐游戏文案、独立的收藏标识及授权资料。

若把两份候选一起加入原题，使用本目录排题参考.csv 和 rotation.json 中的 ${large.size} 题相邻关系。原题和备选不会紧挨着出现。同一幅画的不同备选也会错开。`);
  const combined = {
    "题目一览.html": strToU8(
      questionAlbum(
        readFileSync(new URL("./album.css", import.meta.url), "utf8"),
        added,
        entries,
      ),
    ),
    "先读我.txt": strToU8(`丹青工坊 1.1 · 妈妈的新衣

手机可以直接看「题目一览.jpg」。电脑请先解压整个文件夹，再打开「题目一览.html」。可以直接查看题图、白圈、原色和配方，也可把答案隐藏试着自己认一认。打开时无需联网。

「新增画作」含 ${added.length} 幅画，每画一道首选，另附与现有 35 题混排的相邻关系。
「同画备选」含 ${entries.length} 道额外衣物题，仍是原有画作，按探索性候选单独列出。

每个文件夹内按 questions.csv 看题目，按 palette.json 的 frame.file 在同文件夹内找干净题图。两类候选都没有写入线上游戏。`),
  };
  for (const [name, files] of [
    ["新增画作", unzipSync(additions)],
    ["同画备选", picks],
  ]) {
    for (const [path, content] of Object.entries(files))
      combined[name + "/" + path] = content;
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  let sheet;
  try {
    sheet = await inspectAlbum(browser, combined, out);
  } finally {
    await browser.close();
  }
  combined["题目一览.jpg"] = readFileSync(join(out, "questions.jpg"));
  const whole = zipSync(combined, { level: 0 });
  const verified = unzipSync(whole);
  assert.deepEqual(
    JSON.parse(strFromU8(verified["同画备选/palette.json"])),
    entries,
  );
  writeFileSync(join(out, "questions.zip"), whole);
  return {
    id: entries.map((t) => t.questionId),
    paintings: new Set(entries.map((t) => t.artworkId)).size,
    sheet,
    sha256: fingerprint(whole),
  };
}
