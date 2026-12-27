import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const installer = fileURLToPath(
  new URL("../scripts/install-guard.mjs", import.meta.url),
);

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "nian-guard-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH,
    HOME: cwd,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file",
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  };
  const run = (cmd, ...args) =>
    spawnSync(cmd, args, { cwd, env, encoding: "utf8" });
  const git = (...args) => {
    const r = run("git", ...args);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  git("init", "--initial-branch=feat/local");
  return {
    git,
    run,
    env,
    install: () => run(process.execPath, installer),
    hook: join(cwd, ".git/hooks/pre-push"),
  };
}

test("本地推送保护按目标分支检查，拒绝强推、删除和混合推送", (t) => {
  const { git, run, install, hook } = fixture(t);
  git("init", "--bare", "remote.git");
  git("commit", "--allow-empty", "-m", "first");
  git("commit", "--allow-empty", "-m", "second");
  git("push", "remote.git", "HEAD:refs/heads/main", "HEAD:refs/heads/pre");
  assert.equal(install().status, 0);
  chmodSync(hook, 0o644);
  assert.equal(install().status, 0);
  assert.ok(statSync(hook).mode & 0o100);
  git("commit", "--allow-empty", "-m", "third");
  git(
    "push",
    "remote.git",
    "HEAD:refs/heads/feat/color",
    "HEAD:refs/heads/fix/color",
    "HEAD:refs/heads/gh-pages",
    "HEAD:refs/tags/main",
    "HEAD:refs/tags/pre",
  );
  const refs = git("ls-remote", "remote.git");
  for (const spec of [
    "HEAD:refs/heads/main",
    "+HEAD~2:refs/heads/pre",
    ":refs/heads/main",
    "HEAD:refs/heads/pre",
  ]) {
    const r = run(
      "git",
      "push",
      "remote.git",
      "HEAD:refs/heads/feat/another",
      spec,
    );
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Pull Request/);
    assert.equal(git("ls-remote", "remote.git"), refs);
  }
});

test("保留自定义钩子、符号链接和 core.hooksPath", (t) => {
  const { install, hook, env } = fixture(t);
  const file = hook + ".original";
  writeFileSync(file, "custom");
  symlinkSync(file, hook);
  assert.notEqual(install().status, 0);
  assert.equal(readFileSync(file, "utf8"), "custom");
  rmSync(hook);
  writeFileSync(hook, "custom");
  assert.notEqual(install().status, 0);
  assert.equal(readFileSync(hook, "utf8"), "custom");
  env.GIT_CONFIG_COUNT = "1";
  env.GIT_CONFIG_KEY_0 = "core.hooksPath";
  env.GIT_CONFIG_VALUE_0 = "other-hooks";
  const r = install();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /core.hooksPath/);
});
