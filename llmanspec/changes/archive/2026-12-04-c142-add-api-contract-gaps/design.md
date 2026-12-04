# c142 设计

## 背景

0.12.0 升级清理 BDD 无绑定步骤后，审计（83 条 `registerApiDoc` 路由 vs `llmanspec/specs/`）确认 3 处对外行为已实现、部分有测试，但无 `@req` 句柄：models 的 `role` 过滤、`/v2/templates` CRUD、建笔记本的 `templateId` 套用。

## 决策

1. **r500 role 过滤**：查询 schema 已用角色枚举约束，规格只声明「可选 `role`、仅返回含该角色模型、多角色模型在两种过滤下都出现、非法值 422 `SCHEMA_VALIDATION_FAILED`」，不写角色枚举字面量（枚举归 shared Zod）。
2. **r501 templates CRUD**：规格锁定稳定形状（id/name/configJson/isBuiltin/createdAt）与状态码（201/204/404/409），不约束 Nunjucks 模板语法细节。
3. **r502 templateId 套用**：规格锁定「命中模板按 `sessionTitles`/`sourceTags` 建会话与标签、未知模板 404 且不落库、非法形态 422」。
4. **文档**：`llmanspec/AGENTS.md` 的 frontmatter 字段表补 `title`（0.7.5 起合法且必填），并把过期的 `sdd-workflow` 引用改为上游现名（change-validation r64/r99、change-inspection r34/r46、change-archive r15/r81、change-branching r45）。

## 边界

- 唯一源码改动：`notebooks/router.ts` 的 `POST /v2/notebooks` 把模板存在性校验前移到 insert 之前，消除 404 时残留孤儿笔记本（r502 副作用约束）。无 wire 形状变化、无新依赖、无 schema 变更。
- 其余缺口只补规格与契约测试，不动实现。
- 无迁移/回滚面：改动可单 commit 回退。

## 验证

见 `tasks.md` 验证段；全部命令在 `sdd/c142-add-api-contract-gaps` 分支相对 `a5953b3` 实跑。
