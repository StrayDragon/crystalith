# c144 设计

## 背景

c143 归档时留下五项未解项。逐项取证后确认都是可验证缺口，无需分期。

## 决策

1. `r383`：删除规格中的 `meta` 子句。`CommandSchema` 无该字段、路由不产出、前端无消费方，规格描述的是不存在的可选扩展位；保留 `kind` 字符串枚举与「未知 kind 不影响其余命令」（后者是客户端 MAY 行为，不在服务端场景断言）。
2. 裸 fetch 门禁：新增 `scripts/check-outbound-fetch.ts` 扫描 `apps/server/src`；豁免 `shared/net/outbound-fetch.ts`（包装器本体）与 `shared/slides-availability.ts`（本机 sidecar 探测）；接入 `justfile` 的 `check-static`（CI 与 qa 共用入口）。注释行与接口/类方法声明不计入。
3. `r38`：抽出纯函数 `pickExistingMigrationsFolder(candidates)` 与 `migrationsCandidates()`，`resolveMigrationsFolder()` 组合二者，生产默认行为不变。测试注入临时目录覆盖源码树 / 二进制旁 / CWD 三级与优先级，并断言默认候选顺序。execPath 级真实路径无法在单测伪造，由 `.github/workflows/release.yml` 启动冒烟覆盖。
4. `r67`：直接单测 `drainResearchWorkUnits`——用 `getOrm().insert(researchRuns)` 造 fixture（`searchesUsed >= maxSearches` 且含待处理节点），不经 HTTP 建 run，避免后台 loop 竞态；断言抛 `RESEARCH_BUDGET`。该错误在产品路径被捕获转 budget 确认门，不会以 HTTP 409 暴露，所以不走 HTTP 断言。
5. 串行隔离：`_explicitlySet` 由 `resetConfig` 恒置 `true` 改为 `cfg !== null`，语义从「曾经 reset 过」变为「当前装着 fixture 配置」。前一文件 `resetConfig(null)` 后标志回落，下一文件 `setupIntegrationEnv` 重新 seed。

## 边界

- execPath 级迁移目录解析无法在单测伪造，归 `.github/workflows/release.yml` 启动冒烟。
- 串行隔离声明仅限 `_explicitlySet` 造成的 config 泄漏；`stubEmbedding` 改写 `EmbedStrategy.prototype` 的跨文件泄漏先于本 change 存在，另行处理。
- 裸 fetch 门禁是 **token 级扫描**（词法器跳过注释/字符串/正则字面量；正则起始按前一个 token 与条件括号栈判定，`i++ / 2` 不会被误判为正则；`["fetch"]` 归一为点访问）。已覆盖：`fetch(`、`fetch?.()`、`fetch!(u)`、`fetch<T>(`（任意嵌套，含 `() => void`）、`(fetch)(`、`(0, fetch)(`、`(fetch as T)(`、`(fetch satisfies T)(`、`(fetch)?.()`、`fetch.call/apply(`、`(fetch).call(`、`globalThis[?].fetch(`、`globalThis.fetch[?].call(`、`(globalThis.fetch)(`、`(globalThis.fetch)?.()`、`(globalThis as T).fetch(`、`globalThis?.["fetch"](`、三元与 `case fetch(x):` 里的调用、语句边界分组（`if (ok) (globalThis).fetch(`、块语句后的 `(globalThis).fetch(`、`export default (globalThis).fetch(`）。定义形态（typed 返回、无返回类型方法简写、形参内含括号、`function fetch`）与字符串/注释/正则字面量/属性（含私有 `#`、`this.`）调用不计数。已知漏报（文本级门禁不追）：别名绑定 `const f = fetch`、`eval('fetch(...)')`、单层模板插值 `${fetch(...)}`（嵌套模板会被命中，行为不对称）、运行期动态构造、`fetch.bind(null)(u)` / `globalThis.fetch.bind(null)(u)`、`Reflect.apply(fetch, …)`、把 fetch 当回调传递（如 `xs.map(globalThis.fetch)`）、多层分组 `((globalThis)).fetch(u)` / `((globalThis as any)).fetch(u)` / `((globalThis.fetch))(u)` / `(0, (globalThis)).fetch(u)`、括号化比较与取反 `a > (globalThis).fetch(u)` / `!(globalThis).fetch(u)`、非空断言包装 `(fetch)!(u)` / `(globalThis.fetch)!.call(…)`。已知误报（刻意括号化成员访问，接受）：`(window.location).fetch(u)`、`(globalThis.foo()).fetch(u)`。自测已入库：`apps/server/tests/scripts/check-outbound-fetch.test.ts`（55 种调用形态命中、51 类非调用不命中，并断言多行归一行号）。
- 不改 research 预算模型、不改 `CommandSchema` 形状。

## 验证

见 `tasks.md`。
