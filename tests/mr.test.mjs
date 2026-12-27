import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { route, regression, signoff, inspect } from "../scripts/mr.mjs";

const repo = { full_name: "sample/paint", owner: { login: "maintainer" } };
const author = repo.owner;
const base = "a".repeat(40),
  sha = "b".repeat(40);
function pr(from, target, head = sha, parent = base) {
  return {
    user: author,
    base: { ref: target, sha: parent, repo },
    head: { ref: from, sha: head, repo },
  };
}
const release = pr("pre", "main");

test("MR 只允许本仓库的 feat、fix 进 pre，pre 进 main", () => {
  for (const name of ["feat/palette", "fix/ui/marker"]) route(pr(name, "pre"));
  route(release);
  for (const [from, to] of [
    ["fix/b", "main"],
    ["main", "pre"],
    ["feat/", "pre"],
    ["feat", "pre"],
    ["pre", "test"],
  ])
    assert.throws(() => route(pr(from, to)));
  const fork = pr("pre", "main");
  fork.head.repo = { full_name: "other/paint" };
  assert.throws(() => route(fork));
});

test("预发回归必须是同一仓库、工作流、事件和精确提交，较新失败不可被旧成功覆盖", () => {
  const ok = {
    id: 1,
    head_sha: sha,
    head_branch: "pre",
    head_repository: repo,
    event: "push",
    path: ".github/workflows/regression.yml",
    status: "completed",
    conclusion: "success",
    run_attempt: 1,
  };
  regression(release, [ok]);
  assert.throws(() => regression(release, []));
  for (const change of [
    { head_sha: base },
    { head_branch: "main" },
    { event: "pull_request" },
    { path: "other.yml" },
    { head_repository: {} },
    { status: "in_progress" },
    { conclusion: "cancelled" },
  ])
    assert.throws(() => regression(release, [{ ...ok, ...change }]));
  for (const newer of [{ id: 2 }, { run_attempt: 2 }])
    assert.throws(() =>
      regression(release, [ok, { ...ok, ...newer, conclusion: "failure" }]),
    );
});

test("审核意见绑定当前提交，禁止复用旧意见、外部批准和无结论的自评", () => {
  const ok = {
    user: { login: "second" },
    state: "APPROVED",
    commit_id: sha,
    author_association: "COLLABORATOR",
  };
  const note = {
    user: author,
    author_association: "OWNER",
    state: "COMMENTED",
    commit_id: sha,
    body: "独立复核通过 " + sha + "\n独立审查员已复核边界和回退",
  };
  signoff(release, [ok]);
  signoff(release, [note]);
  for (const bad of [
    { ...ok, user: author },
    { ...ok, author_association: "NONE" },
    { ...note, user: ok.user },
    { ...note, body: "独立复核通过 " + sha },
    { ...note, commit_id: base },
    { ...note, body: "独立复核通过 " + base + "\n旧版" },
  ])
    assert.throws(() => signoff(release, [bad]));
  const block = { ...ok, state: "CHANGES_REQUESTED" };
  assert.throws(() => signoff(release, [block, note]));
  assert.throws(() => signoff(release, [ok, block]));
  signoff(release, [block, ok]);
});

test("真实 Git 历史支持并行开发和再次发版，拒绝夹带未发布的预发提交", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "paint-mr-"));
  const old = process.cwd();
  t.after(() => {
    process.chdir(old);
    rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  git("init", "-b", "main", "-q");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "Test");
  const save = (file) => {
    writeFileSync(file, "sample\n");
    git("add", "-f", file);
    git("commit", "-qm", file);
    return git("rev-parse", "HEAD");
  };
  const publish = (name) => {
    const head = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/" + name, head);
    return head;
  };
  save("first");
  const start = publish("main");
  git("switch", "-qc", "pre");
  save("trial");
  const preview = publish("pre");
  const mixed = save("mixed");
  assert.throws(() => inspect(pr("feat/mixed", "pre", mixed, preview)), /混入/);
  git("switch", "-qc", "feat/new", start);
  const fresh = save("new");
  inspect(pr("feat/new", "pre", fresh, preview));
  assert.throws(
    () => inspect(pr("fix/leak", "pre", save(".env"), preview)),
    /移除/,
  );
  inspect(pr("pre", "main", preview, start));
  git("switch", "-q", "main");
  git("merge", "--no-ff", "-qm", "release", preview);
  const next = publish("main");
  assert.throws(() => inspect(pr("fix/old", "pre", fresh, preview)), /同步/);
  git("switch", "-qc", "fix/ok", next);
  inspect(pr("fix/ok", "pre", save("fixed"), preview));
});
