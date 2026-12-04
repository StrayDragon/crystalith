---
depends_on: []
title: 收口 check-spec-covers 暴露的真错锚与弱断言
branch: sdd/c143-close-spec-anchor-gaps
base_branch: main
base_sha: 471a0e32c3ee8aaee70e48cf0f77c73af2ee03e8
---

## Why

`check-spec-covers` 的语义 token 交叉检查列出 58 条 advisory。逐条核对后，绝大多数是占位符/正则/类型签名造成的启发式误报；确认 6 处真缺口，另有 1 处经复核属启发式噪声：

- `r7` 错锚在 `plugins/registry.test.ts`，实际代理测试在 `net/outbound-fetch.test.ts`；且「非 LLM 路径禁止裸 fetch」无覆盖。
- `r384` 规则要求自定义 preset（`enabled=false`、`source=custom`），测试只覆盖 builtin。
- `r281` 的 500 响应未断言 `INTERNAL_ERROR`（qa-to-source 与 session convert 都缺）。
- `r67` 的 `RESEARCH_BUDGET` 分支未覆盖。
- `r69` 的 HTTP 保护节点拒绝断言在 `research/runtime.test.ts`，但该文件未锚 `r69`。
- `r38` 的场景步骤写了函数名；且 `configPath` 的 env 覆盖无测试，`resetEnvOverlay` 不清 memo 导致 env 变更不生效。
- `r383` 的 `meta` 在 `CommandSchema` 中不存在，无可断言对象——属启发式噪声；为凑 token 写的恒真断言已回退，不新增断言。

## What Changes

- `r7`：`// covers` 从 `plugins/registry.test.ts` 移到 `net/outbound-fetch.test.ts`；补 `proxy_settings` 接线与 `outboundFetch` 代理注入断言，并隔离 `CL_PROXY_*` 环境变量。
- `r384`：`commands-endpoints.test.ts` 补自定义 preset（`enabled=false`、`source=custom`）用例；规格去掉 `key="value"` 伪代码措辞并保留 `GET /v2/commands` 端点名。
- `r383`：不新增断言（中间提交的 `meta` 断言已回退，净 diff 为 0）；该 req 由既有 `kind` 枚举用例覆盖，`meta` 的 advisory 保留为已知噪声。
- `r281`：`conversion-lineage.test.ts` 两类转换均补 `INTERNAL_ERROR` 断言。
- `r67`：`research/runtime.test.ts` 补节点预算耗尽 → 409 `RESEARCH_BUDGET`；场景措辞改为「节点/搜索预算耗尽」。
- `r69`：runtime covers 补 `r69`，并注明仅覆盖保护节点拒绝。
- `r38`：`configuration-governance.feature` 场景去掉函数名；补 `CL_CONFIG_PATH` 与 `CL_SQLITE_VEC_PATH` 覆盖。
- `config-env.ts`：`resetEnvOverlay()` 同时清空 `configPath` memo，修复 reset 后 env 变更不生效。

## 已知未覆盖

- executable-adjacent / CWD 两级解析未逐级断言（仅 source-tree 一级）。
- `r67` 的搜索预算路径未覆盖（用例走节点预算）。
- 「非 LLM 路径禁止裸 fetch」无静态门禁（建议后续补 `scripts/` 审计）。`slides-availability.ts` 的裸 fetch 为刻意本地 sidecar 探测，是唯一例外。
