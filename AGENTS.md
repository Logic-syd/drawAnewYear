# 提交和评审约定

- 开发前读取 [分支与审核流程](docs/review.md)。在本地克隆首次执行 `node scripts/install-guard.mjs`。如已有钩子，请保留原逻辑。
- 从最新 `origin/main` 建 `feat/<说明>` 或 `fix/<说明>`。不向 `pre`、`main` 直接推送，不绕过钩子和审核。GitHub 的 Pull Request 就是本项目的 MR。
- 自测后向 `pre` 提 MR。另请未参与实现的审查者独立查看实际差异，在 PR 的 Review 记录结论和完整提交号。不可虚构审查，不以自测代替复核。
- 用合并提交保留历史。核对合入 `pre` 的确切提交已通过 Pre regression，再由 `pre` 向 `main` 提第二个 MR，重新审核。源提交有变就重跑检查和复核。
- 只有通过审核和测试的 MR 才能合入。没有明确发布要求时不创建正式版本标签、不改动 `gh-pages`。
