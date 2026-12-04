---
depends_on: []
title: 收口 check-spec-covers 暴露的真错锚与弱断言
---

## Why

`check-spec-covers` 的语义 token 交叉检查列出 58 条 advisory 候选。逐条核对后，绝大多数是占位符/正则/类型签名造成的启发式误报；但有 7 处真缺口：

- `r7` 错锚在 `plugins/registry.test.ts`，实际代理测试在 `net/outbound-fetch.test.ts`。
- `r384` 规则要求自定义 preset（`enabled=false`、`source=custom`），测试只覆盖 builtin。
- `r383` 的 `meta` 字段未断言。
- `r281` 的 500 响应未断言 `INTERNAL_ERROR` 错误码。
- `r67` 的 `RESEARCH_BUDGET` 分支未覆盖。
- `r69` 的 HTTP 保护节点拒绝断言在 `research/runtime.test.ts`，但该文件未锚 r69。
- `r38` 的场景步骤写了函数名，违反「场景写可观察行为」守则。

## What Changes

- `r7`：`// covers` 从 `plugins/registry.test.ts` 移到 `net/outbound-fetch.test.ts`。
- `r384`：`commands-endpoints.test.ts` 补自定义 preset（`enabled=false`）用例。
- `r383`：同文件补 `meta`（若存在）为 JSON object 的断言。
- `r281`：`conversion-lineage.test.ts` 补 500 响应的 `INTERNAL_ERROR` 断言。
- `r67`：`research/runtime.test.ts` 补 fork 触发 `RESEARCH_BUDGET` 的用例。
- `r69`：`research/runtime.test.ts` 的 covers 列表补 `r69`。
- `r38`：`configuration-governance.feature` 场景改为可观察行为，去掉函数名。
