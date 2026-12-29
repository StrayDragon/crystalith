# Playbook：变更合并与删盘收口（Archive）

在独立审查通过（无 `CRITICAL`）且准备合并回基准分支时执行。

## 1. 收口前核对

1. 位于该 change 的绑定特性分支且工作区干净（`git status` 无未提交改动）。
2. 若存在 `tasks.md`，全部实现与验证任务已勾选。
3. 已完成 `llman-sdd-review` 独立裁判核验，且`llman-sdd theorem check --deny-changes --run-verify` 与按配置自判的验收门禁全绿（先读 `llmanspec/config.yaml` 的 `specs:` 段：配置了非空 `specs.check_command` 或 `specs.check_dangling_bdd_command` 时，须显式执行对应范围的验收命令（`llman-sdd validate --all --check --strict`、`llman-sdd validate --specs --check --strict`、`llman-sdd validate <id> --check --strict`）并保留真实 harness 输出；两者均未配置时执行 `llman-sdd validate --all --strict`（若 `specs.anchors.enabled: true` 再执行 `llman-sdd validate --anchors --strict`），并结合项目自身测试输出作为证据）。

## 2. 执行收口

- **预演（可选）**：`llman-sdd change archive <id> --dry-run` 预览合并、剪枝与拟重栈计划。
- **唯一收口命令**：`llman-sdd change archive <id>`
  - 合并前自动执行校验 sweep、定理改动门禁，并在配置了 `specs.check_command` / `specs.check_dangling_bdd_command` 时执行对应 harness（未配置时仅跳过测试 harness，不要求配置）。
  - 合并回目标分支、删除 `llmanspec/changes/<id>/`、自动剪除下游活跃 change 的 `depends_on`/`blocks` 引用，并以固定 Git Trailer 提交 `archive(sdd): <id>`（历史回溯走 `git log --grep="Change-Id:"`）。
- **下游自动重栈与分支策略**：
  - 归档后默认按拓扑序以 `git rebase --onto` 自动重栈全部下游栈式分支（传 `--no-restack` 可跳过）。
  - `squash` 模式默认保留原特性分支（传 `--delete-branch` 清理）；`ff` 模式默认删除已合并分支（传 `--keep-branch` 保留）。
- **冲突恢复**：
  - **主合并冲突**：自动回滚目标分支保洁并保留 `changes/<id>/`；请在特性分支合并或变基目标分支解冲、重跑验收与独立审查后重执行 `change archive <id>`（若涉`llmanspec/specs/` 语义漂移或硬定理，先停工向人类汇报）。
  - **下游重栈冲突**：自动 `git rebase --abort` 回滚保洁、保留已完成归档并保活原上游分支；解冲后执行 `llman-sdd change restack <downstream>`。
