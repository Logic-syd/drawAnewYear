# 分支与审核流程

```text
main ──→ feat/<功能> 或 fix/<缺陷> ──→ PR ──→ pre ──→ 回归通过 ──→ PR ──→ main
```

GitHub 把合并请求称为 Pull Request（PR）。每次进 pre、进 main 都要各提一次。gh-pages 继续单独承载试玩页，合并代码不会更新网站或创建正式版标签。

## 开发与自测

在新的克隆目录先运行一次 `node scripts/install-guard.mjs`。钩子会拒绝向 main 和 pre 推送、强推和删除。它只约束当前克隆，不能替代 GitHub 分支保护。

从最新主线开始。下面以新功能为例，修复缺陷用 `fix/<简短说明>`。

```sh
git fetch origin
git switch --no-track -c feat/example origin/main
npm ci
# 完成修改后使用 Node.js 24 自测
npm test
npm run build
npm run studio
npm run friends:50
npm run wechat
# 检查并提交本次改动后
git push -u origin HEAD
gh pr create --base pre
```

代码涉及网页或微信时，分别加跑 `npm run test:50` 或 `npm run test:wechat`。后端改动还要按 [Python 后端说明](../backend/README.md) 在本地用模型和图包复测。记录实测范围、已知问题和回退方法，避免将原图包、密钥、模型权重和构建产物提交到仓库。

## 每个 PR 都要过三项检查

| 检查 | 负责什么 |
| --- | --- |
| MR tests | 在合并预览上跑离线单测，构建画廊、工坊、50 题网页和微信小游戏。 |
| MR review | 核对同仓分支、Git 历史、空白错误和敏感文件路径。发布时还查验对应 pre 回归。 |
| MR signoff | 验证提交给 GitHub 的 Review 是否对应本次源提交，处理要求修改的评审。 |

开发者负责自测。另请没有参与本次实现的人或独立审查代理复核差异，重点检查需求、边界、回归风险、测试缺口和数据安全。涉及工作流、规则集、审核脚本时还要检查权限、执行来源、检查名称及是否存在绕过路径。将阻断问题退回开发分支解决，补交后重新审核。验收时还要核对当前目标分支及合并预览，目标有其他提交时重新核对差异与测试。

在 GitHub 的 Files changed → Review changes 提交 Review，普通会话评论不会触发 MR signoff。协作者可对当前提交选择 Approve。GitHub 禁止给自己提交的 PR 点 Approve，单人维护时，由仓库所有者在独立审查完成后选 Comment，首行按下列格式填写，替换尖括号内内容，第二行开始记录复核者、范围、发现和风险。

```text
独立复核通过 <PR 源分支的完整 40 位提交号>
复核者和结论……
```

这个记录只证明所有者提交了复核结果，系统无法核实线下审查者身份。出现阻断项时不要记录通过。新增提交必须重新复核。所有问题都解决且三项检查通过后，使用 Create a merge commit。保留共同祖先，不压缩合并或变基合并，不删除 pre。并行开发期间只同步 main，避免把待发布的 pre 混进功能分支。Git 历史能核实共同祖先，不能证明最初执行过哪条建分支命令。

## 预发与正式版本

合入 pre 后自动运行 Pre regression，按本次合并提交重跑单测与构建、50 题网页操作及分享、35 题微信接口模拟。无须 AI 密钥。微信模拟不能替代真机。回归失败时，从 main 建 fix 分支，把修复经 PR 合入 pre，重跑回归。若修复依赖尚未发布的功能，先在本地临时合并预览中联调，只提交修复对应的差异。

在 Actions 中核实当前 pre 的回归成功后，执行 `gh pr create --base main --head pre`，附上完整提交号和回归链接。只接收同一仓库 pre 分支的 push 回归。若有更新的回归正在进行、失败或取消，等待修复并重跑。审核人再次核对范围、验收结果与回退计划，通过后用合并提交进入 main。正式发布时从通过审核的 main 提交打标签。需要回退也走 fix 和两次 PR，保留原有历史。

## GitHub 强制保护

在仓库 Settings → Rules → Rulesets 中选择 New ruleset → Import a ruleset，导入 [review.json](../.github/rulesets/review.json)，确认启用 Active。只在首次启用时创建，已有规则集请核对更新，避免重复添加。也可在具有仓库管理写权限的 GitHub CLI 会话中运行一次以下命令。

```sh
gh api --method POST repos/Logic-syd/drawAnewYear/rulesets --input .github/rulesets/review.json
gh api repos/Logic-syd/drawAnewYear/rules/branches/pre
gh api repos/Logic-syd/drawAnewYear/rules/branches/main
```

确认两条分支都有 pull_request、required_status_checks、deletion、non_fast_forward 四项，检查名与上表一致，且无绕过名单。规则集要求解决讨论、使用合并提交、通过三项检查。单人仓库用 MR signoff 核实复核记录，原生强制批准人数设为零。若规则集未启用，Actions 会报告结果，但 GitHub 仍可能允许直推或带失败项合并。
