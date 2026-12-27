import test from "node:test";
import assert from "node:assert/strict";
import { TrialLog } from "../src/trial/log.ts";
import {
  encodeReport,
  decodeReport,
  summarize,
  mergeReport,
  localDay,
} from "../src/trial/records.ts";
import { playtestServer } from "../cloak/trial/server.mjs";
import { season } from "../cloak/season.mjs";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const ids = new Set(season.map((a) => a.id)),
  person = "ab".repeat(12),
  day0 = new Date(2026, 1, 1, 13).valueOf();
function fixture(prior = false) {
  let data = "",
    now = day0;
  const store = { read: () => data, write: (v) => (data = v) };
  const load = () =>
    new TrialLog(
      ids,
      store,
      prior,
      () => {},
      () => now,
      () => person,
    );
  const log = load();
  log.visible(true);
  log.event("view", "M06");
  return { log, load, store, tick: (ms) => (now += ms) };
}
test("试玩小记 · 只计前台活跃用时，真正动笔才算接着画，重新提交才算重试", () => {
  const { log, tick } = fixture();
  tick(1000);
  for (let i = 0; i < 20; i++) log.event("stroke", "M06");
  log.event("submit", "M06", 98.9);
  log.event("resume", "M06");
  log.event("reset", "M06");
  assert.equal(log.report.cards.M06.continued, 0);
  log.event("stroke", "M06");
  tick(5000);
  log.event("submit", "M06", 98.4);
  log.visible(false);
  tick(600000);
  log.visible(true);
  log.event("resume", "M06");
  tick(2500);
  log.event("stroke", "M06");
  log.event("stroke", "M06");
  log.event("submit", "M06", 99.4);
  tick(1500);
  log.event("collect", "M06");
  log.event("collect", "M06");
  log.event("advance", "M06", 99.4);
  tick(1000);
  log.event("view", "L04");
  log.event("stroke", "L04");
  log.event("submit", "L04", 67);
  log.event("advance", "L04", 67);
  log.event("summary", "L04");
  log.event("advance", "M06", 67);
  log.event("advance", "L04", 67);
  const a = decodeReport(log.code, ids),
    s = summarize([a]);
  assert.equal(s.median, 10);
  assert.equal(a.firstDepth, 2);
  assert.equal(s.second, 1);
  assert.deepEqual(s.depths, [0, 0, 1, 0, 0]);
  assert.equal(s.firstDepths[2], 1);
  assert.equal(s.counts.started, 4);
  assert.equal(s.counts.saved, 1);
  assert.equal(s.counts.skipped, 1);
  assert.equal(s.cards.M06.retries, 2);
  assert.equal(s.cards.M06.repeaters, 1);
  assert.equal(s.cards.M06.cleared, 1);
  assert.equal(s.counts.continued, 1);
  assert.equal(s.counts.recovered, 1);
  assert.equal(s.counts.resubmitted, 1);
  assert.equal(s.counts.near, 2);
  assert.deepEqual(a, log.report);
});
test("试玩小记 · 暂停和切回只存本地用时，原样交卷不重复计入差一点与重试", () => {
  const { log, tick } = fixture();
  log.event("stroke", "M06");
  log.event("submit", "M06", 98.9);
  const original = log.code;
  tick(4000);
  log.visible(false);
  tick(1000);
  log.visible(true);
  assert.equal(log.code, original);
  log.event("resume", "M06");
  log.event("submit", "M06", 98.9);
  const same = summarize([decodeReport(log.code, ids)]);
  assert.equal(same.cards.M06.retries, 0);
  assert.equal(same.counts.near, 1);
  assert.equal(same.counts.continued, 0);
  log.event("resume", "M06");
  log.event("stroke", "M06");
  log.event("submit", "M06", 99.4);
  log.event("collect", "M06");
  const next = summarize([decodeReport(log.code, ids)]);
  assert.equal(next.counts.near, 1);
  assert.equal(next.counts.recovered, 1);
  assert.equal(next.cards.M06.retries, 1);
  assert.equal(next.median, 4);
});
test("试玩小记 · 断点、刷新、首访题数、跨天回访与未观察样本分开", () => {
  const f = fixture(),
    { log, tick } = f;
  log.event("stroke", "M06");
  log.event("submit", "M06", 98.2);
  log.event("resume", "M06");
  log.event("stroke", "M06");
  log.event("submit", "M06", 75);
  assert.equal(log.report.firstDepth, 1);
  const early = decodeReport(log.code, ids);
  assert.equal(summarize([early]).observed, 0);
  log.visible(false);
  tick(10000);
  const reloaded = f.load();
  reloaded.visible(true);
  reloaded.event("view", "L04");
  reloaded.event("stroke", "L04");
  reloaded.event("submit", "L04", 60);
  assert.equal(reloaded.report.firstDepth, 2);
  reloaded.visible(false);
  tick(31 * 60000);
  reloaded.visible(true);
  reloaded.event("view", "A05");
  assert.deepEqual(reloaded.report.depths, [1, 0, 1, 0, 0]);
  reloaded.event("stroke", "A05");
  reloaded.event("submit", "A05", 78);
  assert.deepEqual(reloaded.report.depths, [0, 1, 1, 0, 0]);
  reloaded.visible(false);
  tick(86400000);
  const next = f.load();
  next.visible(true);
  const seen = decodeReport(next.code, ids);
  assert.equal(seen.returned, true);
  assert.equal(seen.firstDepth, 2);
  assert.equal(summarize([seen]).kept, 1);
  assert.equal(summarize([seen]).observed, 1);
  const pool = new Map();
  assert(mergeReport(pool, early));
  assert(mergeReport(pool, seen));
  assert(!mergeReport(pool, early));
  assert(!mergeReport(pool, seen));
  assert.equal(pool.size, 1);
  const other = fixture(true);
  other.tick(2 * 86400000 + 10);
  other.log.event("collect", "M06");
  const absent = decodeReport(other.log.code, ids);
  assert(!absent.returned);
  assert.equal(absent.firstCollection, 60);
  assert.equal(summarize([absent]).median, null);
  assert.equal(summarize([absent]).observed, 1);
  assert.equal(localDay(day0), localDay(day0 + 10000));
});
test("试玩小记 · 另一标签页更新次数后不会丢失正在调的一碟或接受旧快照", () => {
  const { log, load } = fixture();
  log.event("stroke", "M06");
  const old = load();
  const next = load();
  next.visible(true);
  next.event("view", "L04");
  next.event("stroke", "L04");
  next.event("submit", "L04", 82);
  log.updateFrom(next);
  log.updateFrom(old);
  log.event("submit", "M06", 98.9);
  const r = decodeReport(log.code, ids);
  assert.equal(r.cards.M06.submitted, 1);
  assert.equal(r.cards.L04.submitted, 1);
  assert.equal(r.firstDepth, 2);
});
test("试玩小记 · 最多只分享一份累积计数，存储失败也可复制，不含私有数据", () => {
  const { log, store } = fixture();
  for (const id of ids) {
    log.event("view", id);
    for (let i = 0; i < 100; i++) {
      log.event("stroke", id);
      log.event("submit", id, 98.5);
      log.event("resume", id);
    }
    log.event("spill", id);
    log.event("advance", id, 98.5);
  }
  assert(log.code.length < 2500);
  assert.equal(Object.keys(decodeReport(log.code, ids).cards).length, 35);
  const raw = JSON.stringify(log.report);
  assert.doesNotMatch(
    raw,
    /contacts|counts|plate|timeStamp|touches|recipe|pointer|address|device|nickname|userAgent|trajectory|href|微信|\d{13}/,
  );
  assert.equal(log.report.cards.M06.continued, 99);
  store.write = () => {
    throw Error("disk full");
  };
  log.event("stroke", "M06");
  assert.equal(log.local, false);
  assert(decodeReport(log.code, ids));
  for (const value of [
    "",
    "DQ1.",
    "DQ1.x",
    log.code + "ffff",
    "DQ1." + "X".repeat(9000),
  ])
    assert.throws(() => decodeReport(value, ids));
  for (const f of [
    (r) => (r.revision = -1),
    (r) => (r.id = "bad"),
    (r) => r.depths.splice(2, 2),
    (r) => (r.firstDay = r.lastDay + 1),
    (r) => (r.firstDepth = 2),
    (r) => (r.cards.M06.near = r.cards.M06.submitted + 1),
    (r) => (r.cards.M06.saved = 2),
    (r) => (r.cards.M06.continued = 1e15),
    (r) => (r.cards.forged = r.cards.M06),
  ]) {
    const r = structuredClone(log.report);
    f(r);
    assert.throws(() => decodeReport(encodeReport(r), ids));
  }
});
test("自愿同步 · 服务端只允许管理口令读取，拒收错误记录，去重并防止旧版本覆盖，清除与到期", async (t) => {
  const root = mkdtempSync(join(process.cwd(), "web-test-notes-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dbFile = join(root, "note.sqlite");
  mkdirSync(join(root, "silk"));
  for (const name of ["index", "notes"])
    writeFileSync(join(root, name + ".html"), '<meta charset="utf-8">');
  const secret = "testing-only-" + person,
    access = person + "." + "8".repeat(48);
  const origin = "https://example.test";
  const { log } = fixture();
  const initial = log.code;
  log.event("stroke", "M06");
  log.event("submit", "M06", 98.9);
  let clock = day0;
  const run = async () => {
    const server = playtestServer({
      dbFile,
      site: root,
      admin: secret,
      origin,
      now: () => clock,
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return server;
  };
  let http = await run();
  t.after(async () => {
    if (http.listening) await new Promise((r) => http.close(r));
  });
  const request = (opts = {}, path = "/api/notes") =>
    fetch("http://127.0.0.1:" + http.address().port + path, opts);
  const write = (code, token = access, method = "PUT", from = origin) =>
    request({
      method,
      headers: { "Content-Type": "application/json", Origin: from },
      body: JSON.stringify({ access: token, code }),
    });
  const read = async () =>
    await (
      await request({ headers: { Authorization: "Bearer " + secret } })
    ).json();
  assert.equal((await request()).status, 401);
  assert.equal(
    (await request({ headers: { Authorization: "Bearer wrong" } })).status,
    401,
  );
  assert.equal((await request({}, "/note.sqlite")).status, 404);
  assert.equal((await request({}, "/admin.txt")).status, 404);
  assert.equal(
    (await write(log.code, access, "PUT", "https://elsewhere.test")).status,
    403,
  );
  assert.equal((await write("invalid")).status, 400);
  assert.equal((await write("D".repeat(10000))).status, 413);
  assert.equal((await write(initial)).status, 204);
  assert.equal((await write(log.code)).status, 204);
  assert.equal((await write(log.code)).status, 204);
  assert.equal((await write(initial)).status, 204);
  assert.deepEqual(await read(), [log.code]);
  assert.equal(
    (await write(log.code, access.replaceAll("8", "9"))).status,
    403,
  );
  assert.equal(
    (await write(log.code, access.replaceAll("8", "9"), "DELETE")).status,
    403,
  );
  await new Promise((r) => http.close(r));
  http = await run();
  assert.deepEqual(await read(), [log.code]);
  assert.equal((await write(log.code, access, "DELETE")).status, 204);
  assert.deepEqual(await read(), []);
  assert.equal((await write(log.code)).status, 204);
  clock += 91 * 86400000;
  assert.deepEqual(await read(), []);
});
