// An OK vote without an issued request, a mismatched reply or an
// unaccounted retry invalidates a release. Prices are estimates in USD.
import assert from "node:assert/strict";
import { fingerprint, model, read, lookup } from "../portrait/cache.mjs";
import { allowance, charge, ledger, live, spent } from "./budget.mjs";
import { settings } from "./evidence.mjs";
const usd = (n) => Math.round(n * 1e7) / 1e7;
const readBatch = (name) => read(new URL(name + ".json", live));
export function receipts(rows = ledger(), loadBatch = readBatch) {
  const batches = new Map(),
    prices = {};
  let unpriced = 0,
    totalRequests = 0;
  for (const [i, row] of rows.entries()) {
    assert.equal(row.n, i + 1);
    assert(
      typeof row.batch === "string" && /^[a-z0-9-]+$/.test(row.batch),
      "记录名称无效",
    );
    assert(["ok", "error"].includes(row.status), "存在未决请求");
    assert(row.reserve > 0 && row.reserve < 0.2);
    const price = charge(row.usage);
    if (price === null) unpriced++;
    if (row.status === "ok") assert(price !== null && price <= row.reserve);
    const stats = (prices[row.batch] ??= {
      calls: 0,
      ok: 0,
      input: 0,
      output: 0,
      usd: 0,
    });
    stats.calls++;
    stats.ok += Number(row.status === "ok");
    stats.input += row.usage?.prompt_tokens ?? 0;
    stats.output += row.usage?.completion_tokens ?? 0;
    stats.usd = usd(stats.usd + (price ?? row.reserve));
    if (!batches.has(row.batch)) batches.set(row.batch, new Map());
    const batch = batches.get(row.batch);
    const entries = batch.get(row.hash) ?? [];
    assert(
      !entries.some((t) => t.status === "ok"),
      "首次成功答复已存在，禁止替换",
    );
    entries.push(row);
    batch.set(row.hash, entries);
  }
  const estimate = spent(rows);
  assert(
    estimate <= settings.operatingLimitUSD && estimate <= settings.budgetUSD,
  );
  const seen = new Set(),
    cache = new Map();
  function verify(tasks) {
    return tasks.map((job) => {
      const { id, batch, body } = job;
      const hash = fingerprint(body);
      const key = batch + " " + hash;
      assert(!seen.has(key), key + " 重复计分");
      seen.add(key);
      const attempts = batches.get(batch)?.get(hash);
      assert(attempts?.length, id + " 缺少 " + batch + " 请求证据");
      totalRequests += attempts.length;
      for (const row of attempts)
        assert(row.id === id && row.reserve === allowance(body));
      const row = attempts.at(-1);
      if (!cache.has(batch)) cache.set(batch, loadBatch(batch));
      const reply = lookup(cache.get(batch), body);
      assert.equal(reply?.model, model);
      if (row.status !== "ok") {
        assert.equal(reply.error, row.error);
        return { id, error: row.error, hash, pass: false };
      }
      assert.equal(fingerprint(reply.content), row.replyHash);
      assert.deepEqual(reply.usage, row.usage);
      return {
        id,
        hash,
        replyHash: row.replyHash,
        answer: job.validate(reply.content),
      };
    });
  }
  function finish() {
    assert.equal(totalRequests, rows.length, "存在未核对的调用");
    for (const [name, items] of batches)
      assert.equal(Object.keys(cache.get(name)).length, items.size);
    return {
      estimate,
      unpriced,
      calls: rows.length,
      ok: rows.filter((r) => r.status === "ok").length,
      prices,
      model,
      failures: rows
        .filter((r) => r.status !== "ok")
        .map(({ id, batch, error }) => ({ id, batch, error })),
    };
  }
  return { verify, finish };
}
export function attach(rows, verdicts, old = false) {
  const map = new Map(verdicts.map((v) => [v.id, v]));
  assert.equal(map.size, verdicts.length);
  assert.equal(
    new Set(rows.map((r) => r.id)).size,
    rows.length,
    "不能重复计算同一幅画",
  );
  assert.equal(
    rows.filter((r) => (old ? !!r.previous : r.primary !== undefined)).length,
    map.size,
    "审查数量与题数不符",
  );
  const list = rows.map((r) => {
    const v = map.get(r.id);
    assert.equal(!!v, old ? !!r.previous : r.primary !== undefined);
    if (!v) return { id: r.id, missing: true, pass: false };
    if (v.error) return { id: r.id, error: v.error, pass: false };
    return { id: r.id, hash: v.hash, replyHash: v.replyHash, ...v.answer };
  });
  const stat = (key) => list.filter((v) => v[key]).length;
  return {
    total: rows.length,
    answered: list.filter((r) => r.hash).length,
    accepted: stat("pass"),
    onCloth: stat("onCloth"),
    baseColor: stat("baseColor"),
    list,
  };
}
