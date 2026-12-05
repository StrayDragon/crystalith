# c144 任务清单

## 规格与源码

- [x] `r383`：删除 `meta` 子句，保留 `kind` 枚举与未知 kind 容错。
- [x] `config-load.ts`：`_explicitlySet = cfg !== null`。
- [x] `db/index.ts`：抽出 `pickExistingMigrationsFolder(candidates)` 与 `migrationsCandidates()`；`resolveMigrationsFolder()` 组合二者，默认行为不变。

## 门禁

- [x] 新增 `scripts/check-outbound-fetch.ts`，接入 `justfile` 的 `check-static`。
- [x] 自测入库：`apps/server/tests/scripts/check-outbound-fetch.test.ts`（55 种调用形态命中、51 类非调用不命中，含嵌套泛型/形参含括号/正则（含 `=>`/`??` 后）/`as`/`satisfies`/私有方法/条件括号/语句边界分组/三元与 `case` 的 `.fetch`/多行与反引号 `["fetch"]`/调用实参括号/已知漏报回归）。

## 测试

- [x] `config-governance.test.ts`：补默认候选顺序与三级优先级用例（18 pass）。
- [x] `runtime.test.ts`：补搜索预算 `RESEARCH_BUDGET` 用例（22 pass）。

## 验证

- [x] 串行 5 文件（不带 `--parallel`）：61 pass（基线 58 且含 4 fail）。命令：`bun test apps/server/tests/shared/config-governance.test.ts apps/server/tests/net/outbound-fetch.test.ts apps/server/tests/research/runtime.test.ts apps/server/tests/sources/conversion-lineage.test.ts apps/server/tests/api-contract/commands-endpoints.test.ts`。
- [x] `_explicitlySet` 造成的 config 泄漏：前一文件以 `resetConfig(null)` 收尾后标志回落，下一文件重新 seed；若前一文件遗留非 null fixture 仍会跳过 seed（5 文件集已验证通过）。`stubEmbedding` prototype 泄漏（先于本 change）不在本次范围。
- [x] `bun scripts/check-outbound-fetch.ts`：exit 0。
- [x] `bun test apps/server/tests/scripts/check-outbound-fetch.test.ts`：2 pass。
