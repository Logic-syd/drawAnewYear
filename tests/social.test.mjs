import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync as file } from "node:fs";
import { season } from "../cloak/season.mjs";
import { mix } from "../src/core.ts";
import { Mixing } from "../src/mixing.ts";
import { SeasonRound } from "../src/seasonRound.ts";
import {
  Daybook,
  invitation,
  shareQuery,
  shareTitle,
  dateWord,
  stampWords,
} from "../src/festival/day.ts";
import { TrialLog } from "../src/trial/log.ts";
import {
  activityNames,
  decodeReport,
  packText,
  unpackText,
  localDay,
} from "../src/trial/records.ts";
import { artPackages } from "../src/festival/packages.ts";
import { Festival } from "../src/festival/screen.ts";

const recipes = JSON.parse(file("tests/season-recipes.json", "utf8"));
const ids = new Set(season.map((a) => a.id));
const memory = (value = "") => ({
  read: () => value,
  write: (v) => {
    value = v;
  },
});
const guest = (id) => ({ kind: "friend", id, rating: 98.9 });
const play = (g, taps = [1]) => {
  for (const t of taps) g.add(t);
  g.confirm();
};
const win = (g) => {
  play(g, recipes.find((r) => r.id === g.art.id).taps);
  assert(g.result.rating >= 99);
};
const unused = () => false;

test("好友同题 · 只认本辑题号和十分位分数，不能从地址带入存档", () => {
  for (const a of season) {
    for (const score of [0, 0.2, 75, 99.9, 100]) {
      const link = shareQuery(a.id, score);
      assert.equal(
        link,
        "challenge=" + a.id + "&mark=" + Math.round(score * 10),
      );
      const data = Object.fromEntries(new URLSearchParams(link));
      assert.deepEqual(
        invitation({ ...data, id: "M00", saved: 1, answer: "foo" }, season),
        { kind: "friend", id: a.id, rating: score },
      );
      assert.doesNotMatch(shareTitle(a, score), /undefined|#|配方|DQ[12]\./);
    }
    for (const mark of [
      true,
      998,
      NaN,
      null,
      "",
      "099",
      "1.1",
      "-1",
      "1e1",
      "1001",
      "Infinity",
      "9999",
      "99%",
      "-0",
      ["995"],
    ]) {
      assert.deepEqual(invitation({ challenge: a.id, mark }, season), {
        kind: "friend",
        id: a.id,
      });
    }
  }
  for (const challenge of [
    "../M06",
    "m06",
    "M99",
    "M06.jpg",
    "__proto__",
    "constructor",
    ["M06"],
    1,
    undefined,
    "",
  ]) {
    assert.equal(invitation({ challenge, mark: "999" }, season), undefined);
  }
});

test("离题 · 原来的画、笔数、用量、上次成绩和接着调都能恢复，未交卷不放行", () => {
  const store = memory(),
    g = new SeasonRound(store, season);
  const original = g.art,
    other = g.nextId;
  const m = new Mixing(g);
  const steps = [2, 2, 5, 2, 5, 5];
  for (const [n, i] of steps.entries()) {
    m.selected = i;
    m.begin({ x: 161, y: 101 });
    if (n % 2) m.move({ x: 321, y: 101 });
    m.end();
  }
  assert.deepEqual(g.counts, [0, 0, 3, 0, 0, 3, 0, 0]);
  assert.deepEqual(g.strokesByPigment, g.counts);
  assert.equal(g.mixed, mix(steps));
  const before = JSON.stringify([g.counts, g.strokesByPigment, g.mixed]);
  assert(!g.enterChallenge(guest("fake")));
  assert(g.enterChallenge(guest(other)));
  assert(!g.canSubmit && !g.canAdvance && !g.done && !g.mixed && g.held);
  assert(!g.enterChallenge(guest(original.id)));
  g.add(4);
  g.advance();
  assert.equal(g.art.id, other);
  assert(g.leaveChallenge());
  assert.equal(g.art, original);
  assert.equal(g.nextId, other);
  assert.equal(JSON.stringify([g.counts, g.strokesByPigment, g.mixed]), before);
  assert(!g.canAdvance);
  g.confirm();
  const last = g.result;
  assert(g.enterChallenge(guest(other)));
  win(g);
  assert(!g.hasSaved(other));
  g.collect();
  g.advance();
  assert.equal(g.art, original);
  assert.equal(g.result, last);
  assert(g.canResume);
  assert(g.resumeMix());
  assert.equal(g.previousVerdict, last);
  assert.equal(JSON.stringify([g.counts, g.strokesByPigment, g.mixed]), before);
  assert(!g.enterChallenge(guest(other)));
  const another = g.nextId;
  assert.notEqual(another, other);
  assert(g.enterChallenge(guest(another)));
  play(g);
  g.leaveChallenge();
  assert.equal(g.previousVerdict, last);
  assert.equal(JSON.stringify([g.counts, g.strokesByPigment, g.mixed]), before);
  m.selected = 6;
  m.begin({ x: 161, y: 101 });
  m.move({ x: 215, y: 101 });
  m.end();
  assert.deepEqual(g.counts, [0, 0, 3, 0, 0, 3, 1, 0]);
  assert.deepEqual(g.strokesByPigment, g.counts);
  assert.equal(g.mixed, mix([...steps, 6]));
  assert.deepEqual(
    g.works.slice(0, 3).map((a) => a.id),
    [original.id, other, another],
  );
  const reopened = new SeasonRound(store, season);
  assert.deepEqual(Object.keys(reopened.best), [original.id, other, another]);
  assert(reopened.hasSaved(other));
  assert.equal(reopened.saved.length, 1);
});

test("临时插题 · 队列里的每幅只交一次，成绩单、回看、补收藏和满册不会丢题", () => {
  for (let trial = 0; trial < 20; trial++) {
    const g = new SeasonRound(memory(), season),
      seen = [];
    while (!g.finished) {
      assert(seen.length < season.length);
      const original = g.art.id;
      if (g.nextId) {
        const choices = g.works.filter(
          (a) => a.id !== original && !g.best[a.id],
        );
        const id = choices[(trial + seen.length) % choices.length].id;
        assert(g.enterChallenge(guest(id)));
        if (trial % 2) {
          win(g);
          g.collect();
        } else play(g);
        seen.push(id);
        g.advance();
        assert.equal(g.art.id, original);
        assert(!g.canAdvance);
      }
      play(g);
      seen.push(original);
      g.advance();
    }
    assert(g.complete);
    assert.deepEqual(
      g.works.map((a) => a.id),
      seen,
    );
    assert.equal(new Set(seen).size, season.length);
    const id = g.works.find((a) => !g.hasSaved(a.id)).id;
    assert(g.enterChallenge(guest(id)));
    assert(!g.finished);
    win(g);
    g.collect();
    g.leaveChallenge();
    assert(g.finished);
    g.revisit(seen.indexOf(id));
    assert(g.collected);
    g.advance();
    assert(g.finished);
    g.restart();
    assert(g.practicing);
    while (!g.finished) {
      if (g.nextId) {
        const another = g.nextId;
        assert(g.enterChallenge(guest(another)));
        win(g);
        g.collect();
        g.leaveChallenge();
        assert.notEqual(g.nextId, another);
      }
      assert(!g.hasSaved(g.art.id));
      win(g);
      g.collect();
      g.advance();
    }
    assert(g.allSaved);
    assert(!g.enterChallenge(guest(id)));
    assert.equal(g.saved.length, season.length);
  }
});

test("同一幅 · 无额外副本，原进度不变，超过容量必须先清盘", () => {
  const g = new SeasonRound(memory(), season);
  g.add(0);
  const id = g.art.id;
  assert(g.enterChallenge(guest(id)));
  assert(!g.held);
  assert.equal(g.strokesByPigment[0], 1);
  assert(!g.canAdvance);
  g.leaveChallenge();
  assert.equal(g.strokesByPigment[0], 1);
  for (let i = 1; i <= 99; i++) g.add(0);
  assert(g.overflow && !g.enterChallenge(guest(g.nextId)));
  g.retry();
  assert(g.enterChallenge(guest(id)));
  win(g);
  g.advance();
  assert.notEqual(g.art.id, id);
  assert(!g.challenge);
});

test("每日一色 · 当地零点换题，连续印、最高颜色、跨年、断签与收齐", () => {
  let now = new Date(2026, 11, 30, 23, 59).getTime();
  const store = memory(),
    make = () => new Daybook(season, store, () => now);
  const book = make(),
    initial = book.state(unused);
  assert.equal(dateWord(initial.day), "12月30日");
  assert.equal(initial.streak, 0);
  const answer = (art, score = 89.8, color = "#ad0914") => ({
    id: art.id,
    rating: score,
    color,
  });
  assert(
    !book.stamp(answer(season.find((a) => a.id !== initial.art.id)), unused),
  );
  assert(book.stamp(answer(initial.art), unused));
  assert(!book.stamp(answer(initial.art, 89), unused));
  assert(!book.stamp(answer(initial.art, 99.9, "#fbd012"), unused));
  let state = make().state(unused);
  assert.equal(state.streak, 1);
  assert.equal(state.total, 1);
  assert.equal(state.week[6].color, "#fbd012");
  assert.equal(state.week[6].score, 999);
  assert.equal(state.week.filter(Boolean).length, 1);
  now = new Date(2026, 11, 31, 0, 1).getTime();
  state = book.state(unused);
  assert.notEqual(state.art.id, initial.art.id);
  assert.equal(state.streak, 1);
  assert(
    !book.stamp(answer(state.art), unused, {
      kind: "daily",
      day: initial.day,
      id: initial.art.id,
    }),
  );
  assert(book.stamp(answer(state.art), unused));
  for (let i = 1; i < 9; i++) {
    now = new Date(2027, 0, i, 12).getTime();
    const cal = book.state(unused);
    assert.equal(dateWord(cal.day), "1月" + i + "日");
    assert(!cal.week.some((st) => st?.id === cal.art.id));
    assert(book.stamp(answer(cal.art), unused));
    assert.equal(make().state(unused).streak, i + 2);
  }
  assert.equal(book.state(unused).week.filter(Boolean).length, 7);
  now = new Date(2027, 0, 10, 0).getTime();
  assert.equal(book.state(unused).streak, 0);
  const saved = (id) => id !== season[3].id;
  const other = new Daybook(season, memory(), () => now);
  assert.equal(other.state(saved).art.id, season[3].id);
  assert.equal(new Daybook(season, memory()).state(() => true).art, undefined);
  assert.equal(
    new Daybook(season, memory(), () => now).state(unused).day,
    localDay(now),
  );
});

test("每日一色 · 异常存储、跨页合并，以及信任边界", () => {
  const bad = () => {
    throw Error("unavailable");
  };
  const b = new Daybook(season, { read: bad, write: bad });
  const day = b.state(unused);
  assert(!day.local);
  assert(b.stamp({ id: day.art.id, rating: 33.3, color: "#000000" }, unused));
  assert.equal(b.state(unused).stamp.score, 333);
  const store = memory(
    JSON.stringify({
      pick: { day: day.day, id: "BAD" },
      stamps: [
        null,
        { day: day.day, id: "BAD", color: "#123456", score: 100 },
        { day: day.day, id: day.art.id, color: "url()", score: 123 },
      ],
    }),
  );
  const one = new Daybook(season, store),
    two = new Daybook(season, store);
  assert.equal(one.state(unused).stamp, undefined);
  assert(one.stamp({ id: day.art.id, rating: 80, color: "#abb002" }, unused));
  assert(!two.stamp({ id: day.art.id, rating: 50, color: "#f40000" }, unused));
  assert.equal(two.state(unused).stamp.score, 800);
  assert(!two.stamp({ id: day.art.id, rating: 81, color: "#fab002" }, unused));
  assert.equal(new Daybook(season, store).state(unused).stamp.score, 810);
});

test("小游戏分包 · 同时请求同一组只下载一次，失败可重试，超时的旧回调不起效", async () => {
  const jobs = [],
    log = [];
  const get = artPackages(
    { M01: "a", M02: "a", M03: "b" },
    (job) => jobs.push(job),
    32,
  );
  const ask = (id) =>
    get(
      id,
      (path) => log.push(path),
      () => log.push("fail:" + id),
      (n) => log.push(n),
    );
  ask("M01");
  ask("M02");
  assert.equal(jobs.length, 1);
  jobs[0].progress(3.2);
  jobs[0].fail();
  ask("M02");
  jobs[0].success();
  jobs[0].progress(23);
  jobs[1].success();
  ask("M01");
  ask("BAD");
  ask("toString");
  assert.deepEqual(log, [
    3,
    3,
    "fail:M01",
    "fail:M02",
    "a/M02.jpg",
    "a/M01.jpg",
    "fail:BAD",
    "fail:toString",
  ]);
  ask("M03");
  await new Promise((resolve) => setTimeout(resolve, 55));
  assert.equal(log.at(-1), "fail:M03");
  ask("M03");
  jobs[2].fail();
  jobs[2].success();
  jobs[3].success();
  assert.equal(log.at(-1), "b/M03.jpg");
  assert.equal(jobs.length, 4);
  let failure = 0;
  artPackages({ M01: "a" }, () => {
    throw Error();
  })(
    "M01",
    () => assert.fail(),
    () => failure++,
  );
  assert.equal(failure, 1);
});

test("小记 · DQ1 和 DQ2 在无浏览器的环境下互通，统计保留原题的接着调", () => {
  for (let n = 0; n < 128; n++) {
    const s = Array.from({ length: n }, (_, i) =>
      String.fromCharCode((i + 47) % 128),
    ).join("");
    assert.equal(packText(s), Buffer.from(s).toString("base64url"));
    assert.equal(unpackText(packText(s)), s);
  }
  for (const s of ["X", "*", "/=", "__", "AAABAB"])
    assert.throws(() => unpackText(s));
  let now = Date.now();
  const store = memory(),
    log = new TrialLog(
      ids,
      store,
      false,
      () => {},
      () => now,
      () => "a".repeat(24),
    );
  log.visible(true);
  log.event("view", "M06");
  log.event("stroke", "M06");
  log.event("submit", "M06", 98.9);
  log.event("resume", "M06");
  assert(log.code.startsWith("DQ1."));
  const original = decodeReport(log.code, ids);
  assert(!original.activity);
  assert.equal(original.cards.M06.near, 1);
  const restore = log.suspend();
  for (const kind of activityNames) log.activity(kind);
  log.event("view", "L01");
  log.event("stroke", "L01");
  log.event("submit", "L01", 9.1);
  log.activity("answer");
  log.activity("stamp");
  restore();
  log.event("stroke", "M06");
  log.event("submit", "M06", 99.4);
  assert(log.code.startsWith("DQ2."));
  const packet = decodeReport(log.code, ids);
  assert.deepEqual(
    Object.values(packet.activity),
    activityNames.map(() => 1),
  );
  assert.equal(packet.cards.M06.recovered, 1);
  assert.equal(packet.cards.L01.recovered, 0);
  now += 86400000;
  log.activity("stamp");
  assert.equal(decodeReport(log.code, ids).activity.stamp, 2);
  const wire = JSON.parse(unpackText(log.code.slice(4)));
  for (const [index, v] of [
    [0, 1e9],
    [1, -1],
    [4, 2],
    [6, 3],
  ]) {
    const row = structuredClone(wire);
    row[10][index] = v;
    assert.throws(() =>
      decodeReport("DQ2." + packText(JSON.stringify(row)), ids),
    );
  }
  assert.throws(() => decodeReport(log.code.replace("DQ2.", "DQ1."), ids));
  assert.equal(new TrialLog(ids, store, true).code, log.code);
});
test("好友挑战 · 冷启动一次，重调不重复记已回答，已收藏邀请不会覆写原件", () => {
  const game = new SeasonRound(memory(), season);
  const id = game.nextId;
  const seen = [];
  const tools = {
    inviteLabel: "发给朋友",
    save: async () => "",
    invite: async () => "",
  };
  const f = new Festival(game, season, memory(), tools, {
    challenge: id,
    mark: "999",
  });
  f.bind({ paint: () => {} }, { activity: (n) => seen.push(n) });
  f.onShow({ challenge: id, mark: "999" });
  f.ready();
  assert.equal(f.isOpen, false);
  assert.equal(f.caption, "好友 99.9%");
  assert(!game.best[id]);
  play(game);
  f.submit(game.result);
  assert.match(f.outcome(), /追上/);
  game.retry();
  win(game);
  f.submit(game.result);
  game.collect();
  const card = f.cardFor(game.result);
  assert.deepEqual(Object.keys(card.dye).sort(), ["color", "rating"]);
  assert.deepEqual(
    seen.filter((x) => x === "friend" || x === "answer"),
    ["friend", "answer"],
  );
  game.leaveChallenge();
  const before = game.art;
  const repeat = new Festival(game, season, memory(), tools, {
    challenge: id,
    mark: "1",
  });
  assert(repeat.isOpen && !game.challenge);
  assert.equal(game.art, before);
  assert.equal(game.saved[0].rating, game.best[id].rating);
});

test("多页 · 合并不信任的存档时校验分数、笔数，保留原题并忽略旧副本", () => {
  const a = new SeasonRound(memory(), season);
  const store = memory(),
    b = new SeasonRound(store, season);
  const id = a.nextId,
    home = a.art.id;
  a.add(1);
  a.add(1);
  const temp = a.works.find((r) => r.id !== home && r.id !== id);
  assert(a.enterChallenge(guest(temp.id)));
  a.add(4);
  assert(b.enterChallenge(guest(id)));
  win(b);
  b.collect();
  const valid = store.read(),
    mutated = JSON.parse(valid);
  mutated.best[id].rating = 1000;
  mutated.saved[0].color = "#fa2400";
  assert.equal(a.syncProgress(JSON.stringify(mutated)), false);
  assert.equal(a.savedCount, 0);
  assert.equal(a.syncProgress(valid), true);
  assert(a.hasSaved(id));
  assert.equal(a.syncProgress(valid), false);
  assert.equal(a.strokesByPigment[4], 1);
  a.confirm();
  a.leaveChallenge();
  assert.equal(a.art.id, home);
  assert.equal(a.strokesByPigment[1], 2);
  assert.equal(a.works.length, 35);
  assert(!a.canAdvance);
  assert.equal(a.syncProgress("not JSON"), false);
  assert.equal(a.savedCount, 1);
  assert.equal(a.works[0].id, id);
  assert.equal(a.works[1].id, temp.id);
  assert.equal(a.works[2].id, home);
  const visited = new Set([id, temp.id]);
  while (!a.finished) {
    assert(!visited.has(a.art.id));
    visited.add(a.art.id);
    play(a);
    a.advance();
  }
  assert.equal(visited.size, 35);
});
test("日印 · 第二个窗口能读到新日印，已入谱的未盖印目标会重新选择", () => {
  const store = memory(),
    one = new Daybook(season, store),
    two = new Daybook(season, store);
  const first = one.state(unused).art;
  const saved = (id) => id === first.id;
  const other = two.state(saved).art;
  assert.notEqual(other.id, first.id);
  assert.equal(one.state(saved).art.id, other.id);
  assert(one.stamp({ id: other.id, rating: 50.1, color: "#ababad" }, saved));
  assert.equal(two.state(saved).stamp.score, 501);
  assert.equal(two.state(() => true).stamp.id, other.id);
});

test("今日年签 · 先拿高分再收藏另一回合，预览和两处分享都保留日印的颜色与分数", () => {
  const art = season.find((a) => a.id === "L12");
  const best = { color: "#AC7A42", rating: 99.4 };
  const saved = { id: art.id, color: "#AC7740", rating: 99.1 };
  const game = {
    art,
    saved: [],
    hasSaved: (id) => game.saved.some((r) => r.id === id),
  };
  const now = new Date(2026, 11, 13, 12).getTime();
  const f = new Festival(game, [art], memory(), {}, undefined, () => now);
  f.submit({ id: art.id, ...best });
  f.submit(saved);
  game.saved.push(saved);
  f.openDay();
  assert.deepEqual(f.cover.dye, best);

  const fills = [],
    taps = new Map();
  let label;
  const canvas = new Proxy(
    {
      fill() {
        fills.push(this.fillStyle);
      },
      fillText(text) {
        label = text;
      },
      createLinearGradient: () => ({ addColorStop() {} }),
    },
    { get: (o, key) => o[key] ?? (() => {}) },
  );
  f.draw(canvas, 390, 844, (_x, _y, _w, _h, fn) => taps.set(label, fn));
  assert(!fills.includes(saved.color));
  assert(fills.includes(best.color));
  for (const name of [stampWords[localDay(now) % 7], "晒今日年签"]) {
    taps.get(name)();
    assert.deepEqual(f.shareCard.dye, best);
    f.close();
  }
  assert.deepEqual(game.saved, [saved]);
});
