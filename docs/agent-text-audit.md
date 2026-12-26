# Agent 文本审计报告

> 基线：`4527d17`（crystalith）。审计对象：仓库内全部面向 agent 的非结构化文本 —— 根/包级 `AGENTS.md`、`CLAUDE.md`、`.agents/skills/**`、`docs/*.md`、`README.md`。
> 原始盘点明细（临时目录）：`/tmp/agent-text-audit/domain-docs.md`（148 条）、`/tmp/agent-text-audit/skills.md`（76 文件）。

## 结论摘要

1. **体量**：agent 文本从 **360,653 B** 降到 **294,812 B**（−18.3%）；其中**常驻上下文**（自动注入的根/包级指令）从 **53,493 B** 降到 **2,893 B**（−94.6%）。
2. **处置**：根 `AGENTS.md` 重写；删除 5 个包级 `AGENTS.md`、2 个包级 `CLAUDE.md`、3 份 `docs`；**skills 全部保留**。
3. **未固化规则脚本**：曾把 8 条约定转成 `check-agent-rules.ts`，因脚本难维护、规则会随实现变化，已整体移除；约定继续由既有门禁与代码模式承载。

## 1. 盘点与分类

### 1.1 文件与体量（审计前）

| 文件 / 集合             |        字节 |  行数 | 处置                                       |
| ----------------------- | ----------: | ----: | ------------------------------------------ |
| `AGENTS.md`（根）       |      21,188 |   296 | 重写为 2,882 B                             |
| `apps/web/AGENTS.md`    |       9,284 |   150 | 删除                                       |
| `apps/server/AGENTS.md` |       5,538 |    73 | 删除                                       |
| `config/AGENTS.md`      |       2,498 |    57 | 删除                                       |
| `e2e/AGENTS.md`         |       2,211 |    40 | 删除                                       |
| `llmanspec/AGENTS.md`   |      12,741 |   132 | 删除（`llman-sdd init --update` 可再生成） |
| `CLAUDE.md` ×3          |          33 |     3 | 保留根指针，删包级                         |
| `.agents/skills/**`     |     262,133 | 9,850 | **保留**                                   |
| `docs/*.md`             |      35,606 |     — | 删 3 个（15,215 B），另修 +45 B            |
| `README.md`             |       9,421 |   147 | 保留，修过时声明                           |
| **合计**                | **360,653** |     — | —                                          |

### 1.2 分类（148 条域文档条目 + 76 个 skill 文件）

| 类别                    | 条目数 |  占比 | 含义                   |
| ----------------------- | -----: | ----: | ---------------------- |
| 复述代码/类型/目录/命令 |     58 | 39.2% | 删                     |
| 可机械执行              |     14 |  9.5% | 转门禁后删散文         |
| 不可约判断              |     48 | 32.4% | 候选保留（须短）       |
| 过时                    |     14 |  9.5% | 删/改                  |
| 上游通用知识            |     14 |  9.5% | 删（可由官方文档替代） |

Skill 侧：76 文件 / 262 KB 中 **76.1% 是上游或工具生成文档**（elysiajs 162 KB + ai-sdk 5.5 KB + llman-sdd 生成物），本仓自撰仅 10.2%。`elysiajs` 的围栏代码块占其 47.1%，且主推 TypeBox `t.*`，与本仓 Zod/Eden 禁令直接冲突（保留但已知冲突）。

### 1.3 逐文件结论（摘要）

- **根 `AGENTS.md`**：目录树、技术栈表、命令块、Zod/Eden 分层表、OpenAPI 文案细则、RAG/Provider 段 —— 复述代码或已被门禁覆盖，删除；保留 7 条判断（AI SDK 编排、拆分准则、qa 容忍度、已知问题纪律、文档同步、spec 书写、后台进程）+ 分发边界 + TS7 约束。
- **`apps/server/AGENTS.md`**：Layout/Commands 复述；不可约事实（macOS SQLite、探针基址、outboundFetch、剪枝闭包同步）已在代码注释/门禁中，删文档不丢信息。
- **`apps/web/AGENTS.md`**：结构/命令/API client/测试/i18n 双字典 —— 复述或过时；Research Lab 隔离、streamdown 白名单由代码/测试承载，fallow 抑制恢复条件由 `.fallowrc.json` 注释承载。
- **`config/AGENTS.md`**：v1→v2 表（含已不存在的 Nunjucks）、顶层 key 清单 —— 删；SearXNG SSOT 已在 `config.ts` 注释中。
- **`e2e/AGENTS.md`**：隔离表复述 `playwright.config.ts`；testid 纪律由测试与 `testids.ts` 承载。
- **`llmanspec/AGENTS.md`**：frontmatter 白名单由 `llman-sdd validate` 强制；spec 书写纪律已回填根 `AGENTS.md`。
- **skills**：按用户要求全部保留；仅记录上游冲突与零引用事实，供后续人工取舍。
- **docs**：删 `ROADMAP.md`（状态台账、已过时）、`search.md`（复述检索实现与 spec）、`test-isolation-parallel.md`（复述 runner 行为且数字过期）。

## 2. 删除与保留

### 删除

- 根 `AGENTS.md` 的复述段 —— 21,188 → 2,882 B。
- 5 个包级 `AGENTS.md` + 2 个包级 `CLAUDE.md`（根指针保留）。
- 3 份 docs：`ROADMAP.md`、`search.md`、`test-isolation-parallel.md`。

### 保留

- 根 `AGENTS.md`（2,882 B）：命令、提交前缀、7 条判断、分发边界、TS7 约束。
- `.agents/skills/**` 全部 76 文件（用户决定）。
- `docs/embedding.md`、`docs/plugins.md`：人类按需文档，已修过时声明（MRL 截断、`extractor` 字段）。
- `README.md`：人类入口，已删「可选 Bearer 认证」与「v1 开放 extractor」两处过时声明。

### 未固化规则脚本（已移除）

曾新增 `scripts/check-agent-rules.ts`（8 条：Zod `desc()`、`.openapi description`、禁 `t.*`、禁 swagger、禁硬编码 z-index、静态 SDK import、OpenAPI 文案、禁 `ts.createProgram`），并挂入 `bun run check:static`。因脚本难维护、规则会随实现变化，已整体回退：脚本删除，根 scripts、`gate-composition.test.ts`、`qa.ts`/`common.ts`、i18n 均回到基线。约定仍由既有门禁（`check-i18n-keys`、`check-outbound-fetch`、`check-spec-*`、`check-app-schema`、`check-env-examples`、`check-provider-deps`）与代码模式承载。

## 3. 最终体量

| 口径                 |    审计前 |    审计后 |   变化 |
| -------------------- | --------: | --------: | -----: |
| 常驻指令（自动注入） |  53,493 B |   2,893 B | −94.6% |
| 全部 agent 文本      | 360,653 B | 294,812 B | −18.3% |

> 口径：不含本报告自身（7,515 B）；含报告为 302,327 B（−16.2%）。

## 4. 局限

1. **静态审计，无运行时证据**：消融实验已按用户要求移除，本报告只陈述盘点、分类与裁剪依据，不声称「删掉不变差」。
2. **事实迁移依赖代码**：包级文档删除后，macOS SQLite、探针基址、fallow 抑制等事实由代码注释/测试承载；若未来回归，应补测试而非恢复散文。
3. **skills 未做内容审计**：按用户要求保留；`elysiajs` 与 `t.*` 禁令冲突、`ai-sdk` 上游重复等已知问题仍存在。
4. **未量化维护成本**：本报告没有度量「文本更新滞后」带来的实际损失，只给出分类与过时清单。
5. **既有漂移未一并修**：`llmanspec/specs/web-extractor-plugins/*.feature` 与 `apps/server/tests/plugins/extractor-selection.test.ts` 仍写 `preferredExtractor`，与文档/代码的 `extractor` 不一致；spec 是行为合约 SSOT，建议另立 change 修正。
6. **前向约束丢失**：`apps/server/AGENTS.md` 里「Bearer 鉴权 MUST 经 Elysia `.macro({ auth })`」随文档删除；鉴权尚未实现（`server.ts` 注明 v2 no auth），接受丢失或后续回填。
