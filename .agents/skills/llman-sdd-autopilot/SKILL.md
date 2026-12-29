---
name: llman-sdd-autopilot
description: 仅手动触发：完成全量定理冲突预检后，驱动实现、硬门禁与独立只读裁判核验的受控自治闭环。
disable-model-invocation: true
metadata:
  version: "0.15.1"
  ethics.risk_level: high
  ethics.prohibited_actions: 未经手动触发启动；跳过定理预检；绕过独立裁判；超重试上限；改 theorems/；跳过配置要求的验收门禁或采信选手报告。
  ethics.required_evidence: 启动前无定理冲突；每轮按自治闭环硬门禁口径保留 validate 真实输出、`llman-sdd theorem check --deny-changes --run-verify` 与 `llman-sdd-review` 无 CRITICAL。
  ethics.refusal_contract: 命中定理冲突、无完整子代理能力或达重试上限时立即停机汇报。
  ethics.escalation_policy: 停机时输出已完成项、阻塞原因与人工决策选项，等待人类介入。
---

# llman-sdd-autopilot：受控自治闭环（仅手动触发）

## 1. 启动前预检（写第一行代码前）

- **全量定理与队列结构预检**：运行 `llman-sdd theorem list`、`llman-sdd theorem check --deny-changes --run-verify` 与 `llman-sdd validate --changes`（此处不加 `--strict`，避免未开始的 `tasks.md` 或未落盘 specs 误锁起步，重点拦截结构/未知依赖 `ERROR` 与 `concurrent spec overlap` 警告）。将全部待执行目标逐一对照活跃项目定理，命中任意冲突**立即停机汇报**。
- **图谱确认门检查**：若待执行项涉及新增或变更核心状态机/业务主流程且尚未经人类确认图谱主干，先停机并请人类运行 `llman-sdd studio serve --open` 对齐图谱，获确认后再进入编码；Agent 严禁自行启动 Hub。
- **环境与预算确认**：确认支持可运行只读校验命令的独立子代理（否则停机询问人工分步或门禁交接），明确拓扑顺序与最大返工轮次（默认 3 轮）。

## 2. 自治闭环

1. **实施**：按 `depends_on` 拓扑序推进（已栈式对齐的分支可直接进入实现），遵守全部定理编码并测试，编辑与验证严格串行。
2. **硬门禁**：先读 `llmanspec/config.yaml` 的 `specs:` 段：配置了非空 `specs.check_command` 或 `specs.check_dangling_bdd_command` 时，须显式执行对应范围的验收命令（`llman-sdd validate --all --check --strict`、`llman-sdd validate --specs --check --strict`、`llman-sdd validate <id> --check --strict`）并保留真实 harness 输出；两者均未配置时执行 `llman-sdd validate --all --strict`（若 `specs.anchors.enabled: true` 再执行 `llman-sdd validate --anchors --strict`），并结合项目自身测试输出作为证据；再运行 `llman-sdd theorem check --deny-changes --run-verify`，全绿后再进审查。
3. **独立裁判**：执行 `llman-sdd-review`，派发全新只读子代理核验项目定理（含语义违背）与门禁证据。
4. **收敛与归档分流**：
   - **无 `CRITICAL`**：汇报达标；若已授权 `llman-sdd change archive <id>`，归档后自动重栈下游栈式分支（若下游冲突文件含 `llmanspec/specs/`，立即停机交人类确认语义；其余代码冲突按提示解冲后跑 `llman-sdd change restack <downstream>`）。
   - **有 `CRITICAL` 且未达上限**：携带问题清单修复后派发全新裁判复审返工改动。
   - **达上限或遇定理冲突**：立即停机，汇报已完成项、阻塞点与可选方案。
