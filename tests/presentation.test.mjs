import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync as read } from "node:fs";
import { friends } from "../cloak/friends50.mjs";
import { season } from "../cloak/season.mjs";
import { notes } from "../cloak/painting-notes.mjs";
import { displayCard } from "../cloak/presentation.mjs";
import { lesson } from "../src/guide.ts";
import { paintingLayout } from "../src/observation.ts";

const json = (path) => JSON.parse(read(path));
const decks = [
  [season, json("cloak/season/cards.json")],
  [
    friends,
    json("tests/screening/mama50/selection.json")
      .filter((row) => row.status === "主选")
      .map((row) => row.card),
  ],
];

test("原画 · 两套显示图保留分析底图的取景、取色点和目标色", () => {
  for (const [deck, originals] of decks) {
    for (const art of deck) {
      const raw = originals.find((c) => c.id === art.id);
      const before = raw.parts[0],
        after = art.parts[0];
      assert.equal(art.title, raw.title);
      assert.equal(after.color, before.color);
      assert.deepEqual(art.separateFrom, raw.separateFrom);
      assert(art.w >= raw.w && art.h >= raw.h, art.id);
      for (const i of [0, 1]) {
        const axis = i ? "y" : "x";
        const ratio = i ? art.h / raw.h : art.w / raw.w;
        function close(value, from) {
          assert(Math.abs(value - from * ratio) <= 0.500001, art.id + axis);
        }
        close(art.focus[i], raw.focus[i]);
        close(art.focus[i] + art.focus[i + 2], raw.focus[i] + raw.focus[i + 2]);
        close(after[axis] + 0.5, before[axis] + 0.5);
        close(after.sample[i] + 0.5, before.sample[i] + 0.5);
      }
    }
  }
});

test("原画 · 手机看画页按实际取景核对清晰度，不能用整张图的尺寸代替", () => {
  for (const art of [...season, ...friends]) {
    const density = (width, height) => {
      return 1 / paintingLayout(art, width, height).crop.scale;
    };
    if (art.id === "Y10") {
      // The supplied scan has only 600 × 1121 real pixels.
      assert.deepEqual([art.w, art.h], [600, 1121]);
      assert(density(392, 674) >= 2.2);
    } else {
      assert(density(392, 674) >= 2.65, art.id);
      assert(density(430, 932) >= 2, art.id);
    }
  }
});

test("看画 · 每幅有自己的两句短解说，同画跨版本一致", () => {
  const cards = new Map([...friends, ...season].map((c) => [c.id, c]));
  assert.equal(cards.size, 63);
  assert.deepEqual(Object.keys(notes).sort(), [...cards.keys()].sort());
  assert.equal(new Set(Object.values(notes)).size, cards.size);
  for (const a of [...season, ...friends, lesson]) {
    const lines = a.note.split("\n");
    assert.equal(lines.length, 2);
    assert(
      lines.every((s) => s.trim() && s.length <= 22 && !/[a-z]/i.test(s)),
      a.id,
    );
    if (a !== lesson) assert.equal(a.note, notes[a.id]);
  }
  assert.match(lesson.note, /写真/);
  assert.match(notes.L03, /丝竹/);
  assert.match(notes.R89, /凉粉/);
});

test("原画 · 错尺寸和损坏文件在打包时拦下", () => {
  assert.throws(() =>
    displayCard(friends[0], Buffer.from([255, 216, 255, 217])),
  );
  assert.throws(() => displayCard(friends[0], read("cloak/T00.jpg")));
});
