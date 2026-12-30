import test from "node:test";
import assert from "node:assert/strict";
import { GuideProgress, guideStep, lesson, Tutorial } from "../src/guide.ts";
import { Mixing } from "../src/mixing.ts";
import { score, strokeWindow } from "../src/core.ts";
import { mixtures } from "../studio/strokeCheck.mjs";
import { framing } from "../src/observation.ts";
import { paintingCredit } from "../src/paintingCredits.ts";
import { friends } from "../cloak/friends50.mjs";
import { season } from "../cloak/season.mjs";

test("画作介绍覆盖两版及教学，保留约年、推测和待考", () => {
  for (const art of [lesson, ...friends, ...season]) {
    const source = paintingCredit(art.id);
    assert(source?.byline && source.full.includes(source.byline), art.id);
    if (source.collection) assert(source.full.includes(source.collection));
  }
  assert.equal(
    paintingCredit("T00").full,
    "明 · 仇英 · 台北故宫博物院藏 · 局部",
  );
  assert.equal(
    paintingCredit("N04").full,
    "清 · 1890年 · 吴嘉猷 · 上海博物馆藏",
  );
  for (const id of ["R70", "R75", "R89"])
    assert.equal(
      paintingCredit(id).full,
      "清 · 约1890年 · 款署周培春 · 惠康收藏馆藏",
    );
  assert.match(paintingCredit("R72").full, /或为郎世宁、金廷标合绘/);
  assert.doesNotMatch(paintingCredit("R73").full, /清/);
  assert.match(paintingCredit("L01").full, /待考/);
  assert.equal(paintingCredit("mirror"), undefined);
});

function follow(swipe) {
  const g = new Tutorial();
  const dish = new Mixing(g);
  const steps = [0, 0, 0, 0, 6, 4, 4, 4];
  const expected = Array(8).fill(0);
  const path = [];
  for (const [n, pigment] of steps.entries()) {
    const step = guideStep(g);
    assert.equal(step.pigment, pigment);
    g.confirm();
    assert(!g.done);
    dish.selected = step.pigment;
    dish.begin({ x: 180, y: 101 });
    if (swipe(n)) dish.move({ x: 303, y: 101 });
    dish.end();
    path.push(score(g.part.color, g.mixed));
    expected[pigment]++;
    assert.deepEqual(g.counts, expected);
    assert.deepEqual(g.strokesByPigment, expected);
  }
  assert(Math.min(...path) >= 95);
  assert.deepEqual(path.slice(-3), [96.2, 98, 99.6]);
  assert.equal(guideStep(g).pigment, -1);
  g.confirm();
  assert.equal(g.result.rating, 99.6);
  assert.deepEqual(g.result.counts, [4, 0, 0, 0, 3, 0, 1, 0]);
  assert.equal(
    g.strokesByPigment.reduce((a, b) => a + b),
    0,
  );
  return g.result;
}

test("仇英红衫 · 六笔以内无捷径，点、划和混用均为朱砂四笔、蛤粉一笔、胭脂三笔", () => {
  let best = 0;
  for (const { hex } of mixtures(strokeWindow.min - 1))
    best = Math.max(best, score(lesson.parts[0].color, hex));
  assert.equal(best, 98.8);
  const tapped = follow(() => false);
  for (let mode = 1; mode < 256; mode++)
    assert.deepEqual(
      follow((n) => mode & (1 << n)),
      tapped,
    );
});
test("引导根据实际落笔更新，滑动取消后回到前一步", () => {
  const g = new Tutorial(),
    m = new Mixing(g);
  const first = guideStep(g);
  m.selected = first.pigment;
  m.begin({ x: 180, y: 101 });
  m.move({ x: 305, y: 101 });
  assert.equal(guideStep(g).pigment, 0);
  m.end(true);
  assert.deepEqual(guideStep(g), first);
  assert(!g.canSubmit);
  m.begin({ x: 180, y: 101 });
  m.end();
  g.add(0);
  g.add(0);
  const third = guideStep(g);
  m.begin({ x: 180, y: 101 });
  m.move({ x: 305, y: 101 });
  assert.equal(guideStep(g).pigment, 6);
  m.end(true);
  assert.deepEqual(guideStep(g), third);
  assert.equal(g.counts[0], 3);
  assert.equal(g.strokesByPigment[0], 3);
});
test("教学收藏可重开，跳过不抹掉色卡，损坏和无存储均可继续", () => {
  let raw = "";
  const store = { read: () => raw, write: (v) => (raw = v) };
  const guide = new GuideProgress(store);
  const secondTab = new GuideProgress(store);
  assert(guide.first);
  guide.finish();
  assert(!new GuideProgress(store).first);
  const result = follow((i) => i % 2 === 0);
  guide.finish(result);
  secondTab.finish();
  assert.deepEqual(secondTab.card, result);
  new GuideProgress(store).finish();
  assert.deepEqual(new GuideProgress(store).card, result);
  const old = {
    ...result,
    counts: [9, 0, 0, 0, 0, 0, 4, 0],
    color: "#DC4331",
    rating: 99.2,
  };
  raw = JSON.stringify({ saved: [old] });
  assert.deepEqual(new GuideProgress(store).card, old);
  raw = JSON.stringify({ saved: [{ ...result, rating: 100 }] });
  assert(!new GuideProgress(store).card);
  const fail = () => {
    throw new Error("blocked storage");
  };
  const local = new GuideProgress({ read: fail, write: fail });
  assert(!local.finish(result));
  assert.deepEqual(local.card, result);
});
test("看画 · 两版所有题目的原色位置在大小屏取景内", () => {
  for (const a of [...season, ...friends, lesson]) {
    const p = a.parts[0];
    for (const [w, h] of [
      [270, 324],
      [328, 578],
      [602, 294],
    ]) {
      const { sx, sy, sw, sh, scale } = framing(a, w, h);
      assert(
        sx >= 0 && sy >= 0 && sx + sw <= a.w + 1e-6 && sy + sh <= a.h + 1e-6,
      );
      assert(sw * scale <= w + 1e-6 && sh * scale <= h + 1e-6);
      assert(p.x >= sx && p.x < sx + sw && p.y >= sy && p.y < sy + sh, a.id);
    }
  }
});
