// Read-only game integration check. Build a throwaway question order in
// memory, without changing the 35 released records or an existing save.
import assert from "node:assert/strict";
import { openBatch } from "../../src/series.ts";
import { near } from "./order.ts";
import { csv } from "./screen.ts";
import { strToU8 } from "fflate";

export function rotation(existing, additions, attempts = 2000) {
  const all = existing
    .map((p) => ({
      id: p.id,
      artworkId: p.id,
      title: p.title,
      color: p.color,
      recipe: p.recipe,
      source: "原题",
    }))
    .concat(
      additions.map((p) => ({
        id: p.questionId ?? p.artworkId,
        artworkId: p.artworkId,
        title: p.questionId ? p.title + " · " + p.label : p.title,
        color: p.color,
        recipe: p.recipe,
        source: p.questionId ? "同画备选" : "新增候选",
      })),
    );
  const size = all.length;
  assert.equal(new Set(all.map((p) => p.id)).size, size);
  const targets = all.map((p) => ({
    id: p.id,
    artworkId: p.artworkId,
    title: p.title,
    color: p.color,
    source: p.source,
    separateFrom: all
      .filter(
        (y) => p !== y && (p.artworkId === y.artworkId || near(p, y).conflict),
      )
      .map((y) => y.id),
  }));
  const batch = targets.map(({ id, title, color, separateFrom }) => ({
    id,
    title,
    separateFrom,
    parts: [{ color, name: title }],
  }));
  let seed = 21;
  const originalRandom = Math.random;
  const starts = new Set();
  let bad = 0,
    conflictCount = 0,
    example;
  const adjacent = targets.reduce((s, t) => s + t.separateFrom.length, 0) / 2;
  const extra = targets.slice(existing.length);
  const together =
    extra.reduce(
      (s, t) => s + extra.filter((q) => q.separateFrom.includes(t.id)).length,
      0,
    ) / 2;
  try {
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < attempts; i++) {
      let save = "";
      const game = openBatch(
        batch,
        { read: () => save, write: (v) => (save = v) },
        () => "",
      );
      assert.equal(new Set(game.works.map((q) => q.id)).size, size);
      starts.add(game.art.id);
      const count = game.works
        .slice(1)
        .filter((q, k) => q.separateFrom.includes(game.works[k].id)).length;
      conflictCount += count;
      if (count) bad++;
      else example ??= game.works.map((q) => q.id);
    }
  } finally {
    Math.random = originalRandom;
  }
  assert.equal(starts.size, size);
  assert(example);
  return {
    scope: "离线混排试验，原题不变。仅供导入时核对相邻关系，不作固定出题顺序。",
    size,
    attempts,
    starts: starts.size,
    bad,
    conflictCount,
    adjacent,
    together,
    example,
    targets,
  };
}

export function spacingCSV({ targets }) {
  const rows = [
    ["编号", "画名与选题", "来源", "原色", "建议错开的画目", "可相邻的画目"],
    ...targets.map((t) => {
      const others = targets.filter((y) => y.id !== t.id);
      const titles = (entries) =>
        entries.map((y) => "《" + y.title + "》").join("、");
      return [
        t.id,
        t.title,
        t.source,
        t.color,
        titles(others.filter((y) => t.separateFrom.includes(y.id))),
        titles(others.filter((y) => !t.separateFrom.includes(y.id))),
      ];
    }),
  ];
  return strToU8(
    "\ufeff" + rows.map((row) => row.map(csv).join(",")).join("\r\n"),
  );
}
