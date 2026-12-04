# c142 任务清单

## 规格与设计

- [x] `design.md`：记录 3 处缺口的取舍、r502 副作用修复与「无 wire 变化」边界。
- [x] `workspace-api-contract` 新增 r500：models 列表 role 过滤、多角色模型与非法取值 422。
- [x] `workspace-api-contract` 新增 r501：generation template CRUD 形状、状态码与内置保护。
- [x] `workspace-api-contract` 新增 r502：建笔记本时 templateId 套用、未知模板 404 不落库、非法形态 422。

## 实现

- [x] `notebooks/router.ts`：模板存在性校验前移到 insert 之前，消除 404 时的孤儿笔记本（r502）。
- [x] `notebooks/router.ts`：POST /v2/notebooks 的 OpenAPI 登记补 `query: NotebookCreateQuerySchema`，文档化 `templateId`。

## 测试

- [x] `contract-surface.test.ts`：多角色夹具 + 3 个 role 用例锚 `// covers: r500`。
- [x] `templates-endpoints.test.ts`：CRUD 往返、内置 409、PATCH/DELETE 不存在 404、templateId 套用、未知模板 404 不落库、非法形态 422，锚 r501/r502。

## 文档

- [x] `llmanspec/AGENTS.md`：字段表补 `title`（0.7.5 起必填；change-validation r64/r99）；过期 `sdd-workflow` 引用改为上游现名；锁定规则段改为 git 分支对比 + review/change diff 审视。

## 验证

- [x] `llman-sdd validate c142-add-api-contract-gaps --check --strict`：首轮因缺 `design.md` 失败（exit 1），补 design.md 后复跑 exit 0、`valid: true`。
- [x] `bun scripts/check-spec-covers.ts` exit 0（437 req 全覆盖）。
- [x] `bun scripts/check-spec-test-paths.ts` exit 0。
- [x] `bun test apps/server/tests/api-contract/contract-surface.test.ts` 19 pass / 0 fail。
- [x] `bun test apps/server/tests/api-contract/templates-endpoints.test.ts` 5 pass / 0 fail。
- [x] `bun test apps/server/tests/bdd/run.test.ts` 30 pass / 0 fail。
- [x] `bun test apps/server/tests/api-contract/openapi-generation.test.ts` 3 pass / 0 fail。
- [x] `bun run check` exit 0。
- [x] `llman-sdd studio validate --specs` PASS。
- [x] `llman-sdd theorem check` ok: true。
