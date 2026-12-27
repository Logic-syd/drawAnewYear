import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}

export function route(pr) {
  const { base, head } = pr;
  requireThat(
    base.repo.full_name === head.repo?.full_name,
    "请从本仓库分支提交",
  );
  requireThat(
    [base.sha, head.sha].every((sha) => /^[0-9a-f]{40}$/.test(sha)),
    "提交号无效",
  );
  if (base.ref === "pre") {
    requireThat(/^(feat|fix)\/.+/.test(head.ref), "pre 只接收 feat/* 或 fix/*");
  } else {
    requireThat(base.ref === "main" && head.ref === "pre", "main 只接收 pre");
  }
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trimEnd();
}

export function inspect(pr) {
  route(pr);
  const { base, head } = pr;
  const main = git("rev-parse", "origin/main");
  requireThat(
    base.sha === git("rev-parse", "origin/" + base.ref),
    "目标分支已更新，请重新检查",
  );
  requireThat(git("merge-base", main, head.sha) === main, "请先同步最新 main");
  if (base.ref === "pre") {
    for (const fork of git("merge-base", "--all", base.sha, head.sha).split(
      "\n",
    )) {
      requireThat(
        git("merge-base", fork, main) === fork,
        "开发分支混入了未发布的 pre 提交",
      );
    }
  } else {
    requireThat(
      head.sha === git("rev-parse", "origin/pre"),
      "请重新核对 pre 最新提交",
    );
  }
  const range = base.sha + "..." + head.sha;
  git("diff", "--check", range);
  const paths = git(
    "diff",
    "--no-renames",
    "--diff-filter=AMT",
    "--name-only",
    "-z",
    range,
  )
    .split("\0")
    .filter(Boolean);
  for (const path of paths) {
    requireThat(
      !/(^|\/)(\.env(\..*)?|project\.private\.config\.json|[^/]+\.(pem|key|p12|pfx|pt))$|^(web|node_modules|minigame|\.venv|backend\/\.(models|cache))\/|^tests\/.*\/images\.zip$/i.test(
        path,
      ),
      "请移除本地配置、密钥、模型或构建产物",
    );
  }
  console.log("分支、提交历史与变更文件检查通过", head.sha);
}

export function regression(pr, runs) {
  route(pr);
  requireThat(pr.base.ref === "main", "只在发布时核对回归");
  const latest = runs
    .filter(
      (r) =>
        r.event === "push" &&
        r.head_branch === "pre" &&
        r.head_sha === pr.head.sha &&
        r.path === ".github/workflows/regression.yml" &&
        r.head_repository?.full_name === pr.base.repo.full_name,
    )
    .sort((a, b) => b.id - a.id || b.run_attempt - a.run_attempt)[0];
  requireThat(
    latest?.status === "completed" && latest.conclusion === "success",
    "当前 pre 提交尚未通过回归，等待成功后重新运行检查",
  );
  console.log("已核实 pre 回归", pr.head.sha, latest.html_url);
}

export function signoff(pr, reviews) {
  route(pr);
  // A single maintainer cannot approve their own PR on GitHub. They can
  // record a separate review as a COMMENTED review, bound to this exact SHA.
  const owner = pr.base.repo.owner.login;
  const decisions = new Map();
  for (const r of reviews) {
    const who = r.user?.login;
    if (
      !who ||
      !["OWNER", "MEMBER", "COLLABORATOR"].includes(r.author_association)
    )
      continue;
    if (r.state === "CHANGES_REQUESTED") decisions.set(who, "block");
    if (r.state === "DISMISSED") decisions.delete(who);
    if (r.commit_id !== pr.head.sha) continue;
    if (r.state === "APPROVED" && who !== pr.user.login)
      decisions.set(who, "pass");
    if (
      r.state === "COMMENTED" &&
      who === owner &&
      who === pr.user.login &&
      r.body?.split(/\r?\n/)[0] === "独立复核通过 " + pr.head.sha &&
      r.body.split(/\r?\n/).slice(1).join("").trim()
    )
      decisions.set(who, "pass");
  }
  const results = [...decisions.values()];
  requireThat(
    !results.includes("block") && results.includes("pass"),
    "需要当前提交的独立复核记录，并处理所有要求修改的评审",
  );
  console.log("当前提交已复核", pr.head.sha);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const pr = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH),
  ).pull_request;
  switch (process.argv[2]) {
    case "inspect":
      inspect(pr);
      break;
    case "regression":
      regression(pr, JSON.parse(readFileSync(0)).workflow_runs);
      break;
    case "signoff":
      signoff(pr, JSON.parse(readFileSync(0)).flat());
      break;
    default:
      throw new Error("请指定 inspect、regression 或 signoff");
  }
}
