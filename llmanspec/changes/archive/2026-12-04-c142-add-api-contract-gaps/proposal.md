---
depends_on: []
title: 补齐 api-contract 审计发现的 3 处未规格化行为
branch: sdd/c142-add-api-contract-gaps
base_branch: main
base_sha: a5953b315b307c4c9fc17709d9d54ddfb4b56639
---

## Why

0.12.0 升级清理了 23 个无运行绑定的 BDD 步骤定义，暴露出若干「已实现、有测试、但规格未覆盖」的对外行为。
审计 83 条已登记路由后确认 3 处缺口：models 的 role 过滤、templates CRUD、建笔记本时的 templateId 套用。
这些行为没有 `@req` 句柄，测试无法反向锚定，规格与实现出现单向漂移。

## What Changes

- `workspace-api-contract` 新增 3 条要求：r500 models role 过滤、r501 templates CRUD、r502 notebook 创建套用模板。
- `contract-surface.test.ts` 的 role 过滤用例补 `// covers: r500`。
- 新增 templates CRUD 契约测试，锚 `// covers: r501`。
- 新增 notebook templateId 套用契约测试，锚 `// covers: r502`。
- 修正 `llmanspec/AGENTS.md` 的 frontmatter 字段表：0.7.5 起 `title` 为合法且必填字段。
