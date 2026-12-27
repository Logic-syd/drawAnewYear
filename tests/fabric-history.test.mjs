import assert from "node:assert/strict";
import { test } from "node:test";
import {
  historyKeys,
  historyKey,
  clearHistory,
  remember,
  recalled,
  validAnswers,
} from "../studio/fabric/history.ts";
import { recognitionSession } from "../studio/fabric/transport.ts";
import { identity } from "../studio/fabric/screen.ts";

class Memory {
  store = new Map();
  get length() {
    return this.store.size;
  }
  key(i) {
    return [...this.store.keys()][i] ?? null;
  }
  setItem(k, v) {
    this.store.set(k, v);
  }
  getItem(k) {
    return this.store.get(k) ?? null;
  }
  removeItem(k) {
    this.store.delete(k);
  }
}
const model = "gpt-6.1-sol",
  asset = new Blob(["原画一"], { type: "image/jpeg" }),
  scene = { people: [], regions: [], model },
  review = { roles: [], model },
  root = "http://127.0.0.1:4187/",
  post = { method: "POST", body: asset };
const key = await historyKey("rule", model, await identity(asset));
test("工坊沿用 · 多人图复核使用 PNG 字节视图，复看次数与局部内容必须都一致", async () => {
  const check = { verdicts: ["保留", "保留"], model };
  const url = new URL("verify?count=2", root);
  const body = new Uint8Array([0, 137, 80, 78, 71, 7]).subarray(1, 5);
  const png = {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body,
  };
  const session = recognitionSession({ model, answers: [] }, async (u) =>
    Response.json(u.pathname === "/segment" ? scene : check),
  );
  await session.fetch(new URL("segment", root), post);
  await session.fetch(url, png);
  const record = session.finish();
  assert(record && !record.reused);
  const again = recognitionSession(record, () => assert.fail("不应重新复看"));
  await again.fetch(new URL("segment", root), post);
  const answer = await again.fetch(url, {
    ...png,
    body: new Uint8Array([137, 80, 78, 71]),
  });
  assert.deepEqual(await answer.json(), check);
  assert(again.finish().reused);
  const mismatch = recognitionSession(record, () => assert.fail());
  await mismatch.fetch(new URL("segment", root), post);
  await assert.rejects(
    mismatch.fetch(url, { ...png, body: new Uint8Array([137, 80, 78, 72]) }),
    /不一致/,
  );
});
async function initial() {
  const session = recognitionSession({ model, answers: [] }, async (url) =>
    Response.json(url.pathname === "/segment" ? scene : review),
  );
  await session.fetch(new URL("segment", root), post);
  await session.fetch(new URL("roles?faces=0.1", root), post);
  return session.finish();
}
test("工坊沿用 · 全图和角色复核同时命中，禁用后重做。只保留结构化记录", async () => {
  const fresh = await initial();
  assert(!fresh.reused && validAnswers(fresh));
  const memory = new Memory();
  fresh.answers[0].body.headers = { Authorization: "Bearer test-only" };
  fresh.answers[0].body.name = "原画一.jpg";
  assert(await remember(memory, key, fresh));
  const raw = memory.getItem(key);
  assert.doesNotMatch(
    raw,
    /原画一|Bearer|test-only|image\/jpeg|data:image|http:|base64/,
  );
  const answers = await recalled(memory, key, model);
  let calls = 0;
  const reused = recognitionSession({ model, answers }, async () => {
    calls++;
    throw Error("不应发送");
  });
  assert.deepEqual(
    await (await reused.fetch(new URL("segment", root), post)).json(),
    scene,
  );
  assert.deepEqual(
    await (await reused.fetch(new URL("roles?faces=0.1", root), post)).json(),
    review,
  );
  assert(reused.finish().reused);
  assert.equal(calls, 0);
  assert.equal(await recalled(memory, key, "other"), undefined);
  assert.notEqual(key, await historyKey("rule2", model, await identity(asset)));
  assert.notEqual(
    key,
    await historyKey("rule", model, await identity(new Blob(["原画二"]))),
  );
  assert.notEqual(
    key,
    await historyKey("rule", "other", await identity(asset)),
  );
  const changed = recognitionSession({ model, answers }, async () => {
    calls++;
    return Response.json(scene);
  });
  await changed.fetch(new URL("segment", root), {
    ...post,
    body: new Blob(["更换的缩略图"]),
  });
  assert(!changed.finish().reused);
  assert.equal(calls, 1);
});
test("工坊沿用 · 只命中全图时不拼接两次识别，损坏的记录不重放，错误不记入", async () => {
  const fresh = await initial();
  const memory = new Memory();
  assert(await remember(memory, key, fresh));
  const value = JSON.parse(memory.getItem(key));
  value.answers[0].body.people.push({ cue: "另一人" });
  memory.setItem(key, JSON.stringify(value));
  assert.equal(await recalled(memory, key, model), undefined);
  memory.setItem(key, "broken");
  assert.equal(await recalled(memory, key, model), undefined);
  const session = recognitionSession(fresh, async () =>
    assert.fail("不应混合重放和新识别"),
  );
  await session.fetch(new URL("segment", root), post);
  assert.throws(() => session.finish(), /不完整/);
  await assert.rejects(
    session.fetch(new URL("roles?faces=0.2", root), post),
    /不一致/,
  );
  for (const response of [
    new Response("", { status: 502 }),
    Response.json({ ...scene, sam: true }),
    Response.json({ error: "failed" }),
    new Response("bad"),
  ]) {
    const failed = recognitionSession(
      { model, answers: [] },
      async () => response,
    );
    await failed.fetch(new URL("segment", root), post);
    assert.equal(failed.finish(), undefined);
  }
  const half = recognitionSession({ model, answers: [] }, async (url) =>
    url.pathname === "/segment"
      ? Response.json(scene)
      : new Response("", { status: 502 }),
  );
  await half.fetch(new URL("segment", root), post);
  await half.fetch(new URL("roles?faces=0.2", root), post);
  assert.equal(half.finish(), undefined);
  const blocked = {
    getItem() {
      throw Error();
    },
    setItem() {
      throw Error();
    },
  };
  assert.equal(await recalled(blocked, key, model), undefined);
  assert.equal(await remember(blocked, key, fresh), false);
  fresh.answers[0].body.people = ["长".repeat(20000)];
  assert.equal(await remember(memory, key, fresh), false);
});
test("工坊沿用 · 上限 200 份，不动浏览器中其他存储", async () => {
  const fresh = await initial(),
    storage = new Memory();
  storage.setItem("other-key", "unchanged");
  for (let i = 0; i < 204; i++) {
    const k = await historyKey(
      "rule",
      model,
      await identity(new Blob([String(i)])),
    );
    assert(await remember(storage, k, fresh));
    assert.deepEqual(await recalled(storage, k, model), fresh.answers);
  }
  assert.equal(historyKeys(storage).length, 200);
  clearHistory(storage);
  assert.equal(storage.length, 1);
  assert.equal(storage.getItem("other-key"), "unchanged");
});
