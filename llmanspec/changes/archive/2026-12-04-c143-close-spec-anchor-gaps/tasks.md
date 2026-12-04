# c143 任务清单

## 锚点与断言

- [x] `r7`：`// covers` 移到 `net/outbound-fetch.test.ts`；补 `proxy_settings` 接线与 `outboundFetch` 代理注入断言。
- [x] `r384`：`commands-endpoints.test.ts` 补自定义 preset（`enabled=false`、`source=custom`）用例。
- [x] `r383`：不新增断言（`meta` 断言已回退，净 diff 为 0）；该 req 由既有 `kind` 枚举用例覆盖。
- [x] `r281`：两类转换均补 500 响应 `INTERNAL_ERROR` 断言。
- [x] `r67`：`research/runtime.test.ts` 补节点预算耗尽 → 409 `RESEARCH_BUDGET`。
- [x] `r69`：runtime covers 补 `r69`，并注明仅覆盖保护节点拒绝。

## 规格

- [x] `r38`：场景去掉函数名，改为可观察行为。
- [x] `r384`：规则去掉伪代码措辞，保留 `GET /v2/commands` 端点名。
- [x] `r67`：场景预算措辞改为「节点/搜索预算耗尽」。

## 实现

- [x] `config-env.ts`：`resetEnvOverlay()` 清空 `configPath` memo，修复 reset 后 env 变更不生效。

## 验证

- [x] `llman-sdd validate c143-close-spec-anchor-gaps --check --strict`：exit 0，`valid: true`。
- [x] `llman-sdd theorem check`：exit 0，`ok: true`，`S0_ABSENT`。
- [x] `bun run check`：exit 0。
- [x] `bun scripts/check-spec-covers.ts`：advisory 58 → 52，目标 req 除 `r383`（`meta` 无实现）外全部清除。
- [x] `bun scripts/check-spec-test-paths.ts`：exit 0，0 处测试文件引用。
- [x] `bun test apps/server/tests/api-contract/commands-endpoints.test.ts` 5 pass。
- [x] `bun test apps/server/tests/research/runtime.test.ts` 21 pass。
- [x] `bun test apps/server/tests/sources/conversion-lineage.test.ts` 7 pass。
- [x] `bun test apps/server/tests/net/outbound-fetch.test.ts` 9 pass（干净 env）。
- [x] `CL_PROXY_ENABLED=false bun test apps/server/tests/net/outbound-fetch.test.ts` 9 pass。
- [x] `CL_PROXY_HTTPS_URL=http://evil-proxy bun test apps/server/tests/net/outbound-fetch.test.ts` 9 pass。
- [x] `bun test apps/server/tests/shared/config-governance.test.ts` 16 pass。
