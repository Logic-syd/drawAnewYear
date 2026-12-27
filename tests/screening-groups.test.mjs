import test from "node:test";
import assert from "node:assert/strict";
import { pairedRoles, assignRoles } from "../studio/screening/groupRoles.ts";
import { recognitionSession } from "../studio/screening/transport.ts";
import { applyDecisions, selection } from "../studio/screening/decision.ts";
import { parseRoles } from "../studio/roleRequest.mjs";
import { fingerprint, model } from "../studio/portrait/cache.mjs";
import { groupRecords, roleRepliesFor } from "../studio/screening/fixtures.mjs";
const subject = (id, kind = "女子") => ({
  id,
  kind,
  face: [id * 30, 221],
  cue: "同伴",
});
const wearers = [subject(2), subject(5)];
const scene = (people = wearers) => ({
  people,
  regions: people.map((wearer) => ({
    wearer,
    owner: wearer.id,
    label: "外袍",
    layer: "主衣",
  })),
});
const pass = { metrics: {}, reason: "" };
const skip = { reason: "过小" };
const votes = (...kinds) => ({
  ids: [2, 5],
  roles: kinds.map((kind) => ({ kind, clue: "依据画面" })),
});
test("prior role and face checks, lone figures and rejected fabrics incur no duplicate requests", () => {
  assert.equal(pairedRoles(scene(), true, [pass, pass]), undefined);
  assert.equal(pairedRoles(scene([subject(1)]), false, [pass]), undefined);
  assert.equal(pairedRoles(scene(), false, [skip, skip]), undefined);
  assert.equal(
    pairedRoles(scene([subject(2), subject(5, "孩童")]), false, [pass, pass]),
    undefined,
  );
  assert.deepEqual(pairedRoles(scene(), false, [skip, pass]), {
    ids: [2, 5],
    faces: "60,221|150,221",
  });
});
test("the crowd limit applies to the actual query, including all wearers", () => {
  const group = scene(Array.from({ length: 15 }, (_, i) => subject(i + 1)));
  group.regions = group.regions.slice(-2);
  assert.deepEqual(pairedRoles(group, false, [pass, pass]), {
    ids: [14, 15],
    faces: "420,221|450,221",
  });
});
test("a disagreement can only disqualify that person's clothing", () => {
  const initial = scene();
  for (const other of ["男子", "孩童", "未明"]) {
    const next = assignRoles(initial, votes("女子", other));
    assert.equal(next.people[0], initial.people[0]);
    assert.equal(next.regions[0], initial.regions[0]);
    assert.equal(next.people[1].disputed, true);
    assert.equal(next.regions[1].wearer, next.people[1]);
    assert.equal(next.regions[1].owner, 5);
    assert.equal(next.regions[1].excluded, "角色判断不一致");
    assert.deepEqual(
      selection(
        applyDecisions(next, [pass, { reason: next.regions[1].excluded }]),
      ).eligible,
      [0],
    );
  }
  assert.deepEqual(assignRoles(initial, votes("女子", "女子")), initial);
  assert(!initial.people[1].disputed && !initial.regions[1].excluded);
  assert.throws(
    () => assignRoles(initial, { ...votes("女子", "女子"), ids: [5, 2] }),
    /编号/,
  );
  assert.throws(
    () => assignRoles(initial, { ...votes("女子", "女子"), ids: [2, 9] }),
    /编号/,
  );
});
test("cached scenes lacking a required second role check never silently bill", async () => {
  const step = {
    method: "POST",
    body: new Blob(["jpeg"], { type: "image/jpeg" }),
  };
  const origin = "http://127.0.0.1:4187";
  const roles = origin + "/roles?faces=60,221|150,221";
  let count = 0;
  const send = async (input) => {
    count++;
    const data = input.endsWith("segment") ? scene() : votes("女子", "孩童");
    return Response.json({ model, ...data });
  };
  const first = recognitionSession({ model, answers: [] }, send);
  await first.fetch(origin + "/segment", step);
  const old = { model, answers: structuredClone(first.finish().answers) };
  await first.fetch(roles, step);
  const stored = first.finish();
  assert.equal(count, 2);
  const replay = recognitionSession(stored, send);
  await replay.fetch(origin + "/segment", step);
  assert.deepEqual(
    (await (await replay.fetch(roles, step)).json()).roles,
    votes("女子", "孩童").roles,
  );
  assert(replay.finish().reused);
  for (const past of [old, stored]) {
    const it = recognitionSession(past, send);
    await it.fetch(origin + "/segment", step);
    await assert.rejects(
      it.fetch(past === old ? roles : roles.replace("60,", "65,"), step),
      /复核记录不一致/,
    );
  }
  assert.equal(count, 2);
});
test("real repeated role checks distinguish unconfirmed subjects from two women", () => {
  const { controls, receipts, links } = groupRecords();
  for (const id of ["N02", "N09"]) {
    const list = controls.filter((t) => t.id === id);
    assert.deepEqual(
      list.map((t) => t.mode),
      ["base", "small", "medium", "chat", "mobile", "base", "base"],
    );
    assert.equal(new Set(list.map((t) => t.positions)).size, 1);
    assert.equal(new Set(list.map((t) => t.hash)).size, 5);
    for (const t of list) {
      assert.equal(t.reply.model, model);
      const { roles } = parseRoles(t.reply.content, 2);
      assert(roles.every((r) => (r.kind === "女子") === (id === "N09")));
      if (t.index < 5)
        assert.equal(
          fingerprint(receipts[t.hash].content),
          fingerprint(t.reply.content),
        );
    }
  }
  assert(
    links.some(
      (t) =>
        t.n === 102 &&
        t.id === "N02" &&
        t.hash === controls.find((c) => c.id === "N02" && c.index === 0).hash,
    ),
  );
  for (const t of links) {
    assert(t.possible);
    const answer = receipts[t.hash];
    assert.equal(answer.model, model);
    assert.equal(parseRoles(answer.content, t.people).roles.length, t.people);
  }
});

test("旧图组号与角色复核分开，只核对真实请求且不合并重复凭证", () => {
  const base = [{ group: 0 }, { group: 2 }];
  const hash = fingerprint("role");
  const reply = { content: "checked" };
  const entry = { group: 3, roleReceipt: { hash, reply } };
  assert.deepEqual(roleRepliesFor(base), {});
  assert.deepEqual(roleRepliesFor([...base, entry]), { [hash]: reply });
  assert.throws(() => roleRepliesFor([entry, entry]));
  assert.throws(() => roleRepliesFor([{ roleReceipt: { reply } }]));
});
