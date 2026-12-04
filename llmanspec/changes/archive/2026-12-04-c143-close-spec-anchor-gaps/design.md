# c143 设计

## 背景

`check-spec-covers` 的语义 token 交叉检查列出 58 条 advisory。逐条核对后区分两类：启发式误报（占位符、正则、类型签名、环境变量名）与真缺口（错锚、弱断言、规格措辞违规）。

## 决策

1. 只修真缺口，不动误报——不加白名单，避免掩盖真错锚。
2. `r7`：锚点从 `plugins/registry.test.ts` 移到 `net/outbound-fetch.test.ts`；补 `proxy_settings` 接线与 `outboundFetch` 代理注入断言。
3. `r384`：补自定义 preset（禁用态、`source=custom`）用例；规格去掉 `key="value"` 伪代码措辞并保留端点名。
4. `r383`：不新增断言（中间提交的 `meta` 恒真断言已回退，净 diff 为 0）——`CommandSchema` 无 `meta` 字段，无可断言行为；该 req 由既有 `kind` 枚举用例覆盖。「未知 kind 不破坏其余命令」属客户端行为，服务端不产出未知 kind，未断言。
5. `r281`：qa-to-source 与 session convert 两类转换均断言 `INTERNAL_ERROR`。
6. `r67`/`r69`：补节点预算耗尽触发 `RESEARCH_BUDGET`；`r69` 锚到 runtime 测试并注明「仅保护节点拒绝，闭包语义见 prune-closure」。
7. `r38`：规格场景去掉函数名；补 `CL_CONFIG_PATH` 与 `CL_SQLITE_VEC_PATH` 覆盖。

## 边界

- 源码改动仅一处：`config-env.ts` 的 `resetEnvOverlay()` 同时清空 `configPath` memo。原实现把路径永久缓存，`resetConfig()` 后 env 变更不生效；该清空让测试与热重载语义一致。
- 未覆盖：`r38` 的 executable-adjacent / CWD 两级解析未逐级断言（现有仅 source-tree 一级）；`r67` 的搜索预算路径未覆盖（用例走节点预算）；「非 LLM 路径禁止裸 fetch」无静态门禁（建议后续补 `scripts/` 审计）。
- 测试隔离：`outbound-fetch.test.ts` 在 `beforeEach` 清空 `CL_PROXY_*`、`afterEach` 恢复，避免 Bun 加载 `.env` 注入的代理覆盖干扰断言。
- 裸 fetch 例外：`slides-availability.ts` 的裸 fetch 为刻意本地 sidecar 探测，是唯一例外。
- 已知 advisory：`r383` 的 `meta` 仍报 token 缺失——规格写「MAY 存在」，实现不产出该字段，无可断言对象，保留为启发式噪声。
- 无迁移/回滚面。

## 验证

见 `tasks.md`；命令在 `sdd/c143-close-spec-anchor-gaps` 分支相对 `471a0e3` 实跑。
