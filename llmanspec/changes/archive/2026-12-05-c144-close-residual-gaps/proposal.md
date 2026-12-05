---
depends_on: []
title: 收口 c143 遗留的五项规格与门禁缺口
branch: sdd/c144-close-residual-gaps
base_branch: main
base_sha: 63a2a5fd6d75f4803478db7b8ae5aae4ab6d2697
---

## Why

c143 归档时留下五项未解项，逐项取证后确认都属可验证缺口，不需要分期：

- `r383` 场景写了 `meta`（若存在）为 JSON object，但 `CommandSchema` 无该字段、路由不产出、前端无消费方——属规格虚设。
- 「非 LLM 路径禁止裸 fetch」只有 `apps/server/AGENTS.md` 的文字约束，没有机器门禁；实际裸 `fetch(` 仅 `outbound-fetch.ts` 本体与 `slides-availability.ts` 本地 sidecar 两处。
- `r38` 的迁移目录三级候选只测了源码树一级；CWD 级可通过注入候选测试，execPath 级只能由发布 workflow 冒烟覆盖。
- `r67` 的搜索预算分支未覆盖：该错误在 `finishWaveOrSynthesize` 被捕获转 budget 确认门，不会以 HTTP 409 暴露，需直接单测 `drainResearchWorkUnits`。
- 串行（非 `--parallel`）跑多文件时 conversion-lineage 出现 r276/r277 vec 维数失败，根因是 `_explicitlySet` 模块级标志跨文件泄漏，导致后续文件的 `setupIntegrationEnv` 跳过 `seedChatModel`。

## What Changes

- `r383`：删除规格中的 `meta` 子句，保留 `kind` 字符串枚举与「未知 kind 不影响其余命令」。
- 新增 `scripts/check-outbound-fetch.ts`：扫描 `apps/server/src` 裸 `fetch(`，allowlist 为 `outbound-fetch.ts` 与 `slides-availability.ts`；接入 `justfile` 的 `check-static`。
- `r38`：抽出 `pickExistingMigrationsFolder` 纯函数并注入临时目录，覆盖源码树 / 二进制旁 / CWD 三级与优先级；execPath 级在 design 注明由 `.github/workflows/release.yml` 启动冒烟覆盖。
- `r67`：补 `drainResearchWorkUnits` 在 `searchesUsed >= maxSearches` 时抛 `RESEARCH_BUDGET` 的单测。
- `config-load.ts`：`_explicitlySet` 改为 `cfg !== null`，语义从「曾经 reset 过」变为「当前装着 fixture 配置」，消除串行泄漏。

## 已知边界

- execPath 级迁移目录解析无法在单测伪造，归发布冒烟。
- `slides-availability.ts` 的裸 fetch 是刻意本地 sidecar 探测，门禁显式豁免。
