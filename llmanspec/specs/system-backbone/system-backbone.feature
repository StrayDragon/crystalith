# language: zh-CN
# purpose: 定义 Crystalith 的系统分层视图：L0 端到端主干图挂接来源与研究生命周期子图；L1 按域维护静态能力清单，不建状态图或流程图，避免机械复述能力名。能力细节留在各能力规格与源码。

功能: system-backbone

  @req:r503
  规则: L0 backbone spans platform, workspace, ingestion, retrieval, generation and studio
    端到端主流程为：平台治理 → 工作区装配 → 来源导入 → 解析与摘要 → 索引与嵌入 → 检索与缓存 → 对话生成 →（追问回流检索；发起研究进入研究运行；发起工作室任务进入工作室输出；直接回答收束）→ 收束。L0 节点 MUST 保持主干级粒度；来源导入与研究运行 MUST 通过 @nodes 引用列挂接对应生命周期子图（r510、r511），其余能力边界见 r504–r509 的静态清单。

    @flow
    场景大纲: 主干推进
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 装配平台 | 平台治理 |
        | 平台治理 | 装配工作区 | 工作区装配 |
        | 工作区装配 | 导入来源 | 来源导入 |
        | 来源导入 | 解析 | 解析与摘要 |
        | 解析与摘要 | 建索引 | 索引与嵌入 |
        | 索引与嵌入 | 检索 | 检索与缓存 |
        | 检索与缓存 | 提问 | 对话生成 |
        | 对话生成 | 追问 | 检索与缓存 |
        | 对话生成 | 发起研究 | 研究运行 |
        | 对话生成 | 发起工作室任务 | 工作室输出 |
        | 对话生成 | 直接回答 | [结束] |
        | 研究运行 | 收束 | [结束] |
        | 工作室输出 | 收束 | [结束] |

    @nodes
    场景大纲: 主干节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准 |
        | 平台治理 | 流程 |  | 平台 | 平台装配与门禁（非业务能力节点） | 门禁绿 |
        | 工作区装配 | 流程 |  | 前端 | 工作区外壳与面板装配 | 工作区可用 |
        | 来源导入 | 流程 | @req:r510 | 服务端 + 前端 | 上传、URL 与连接器导入 | 来源落库 |
        | 解析与摘要 | 流程 |  | 服务端 | 解析、摘要与转换 | 解析完成 |
        | 索引与嵌入 | 流程 |  | 服务端 | 嵌入、索引运维与 MRL 截断 | 索引可检索 |
        | 检索与缓存 | 流程 |  | 服务端 | 检索策略、缓存与全局搜索 | 结果稳定 |
        | 对话生成 | 流程 |  | 服务端 + 前端 | 提示词预设、生成与事件信封 | 回答落地 |
        | 研究运行 | 流程 | @req:r511 | 服务端 + 前端 | ResearchRun 编排与研究 Lab | Run 收束 |
        | 工作室输出 | 流程 |  | 服务端 + 前端 | 输出类型、幻灯片与渲染导出 | 输出落库 |

  @req:r504
  规则: L1 source domain covers import, extraction, parsing, summary and governance
    来源域能力清单（L1 静态索引）：文件上传与 URL 导入（source-ingestion-upload-and-url）、网页提取（web-extractor-plugins）、文件解析（parser-plugins 与 source-ingestion-core）、摘要与转换（source-ingestion-summary-and-conversion）、来源管理与标签（source-ingestion-management-and-tags）、外部连接器（source-connectors）。三入口（文件、URL、连接器）MUST 汇聚到摘要与转换，再进入管理。

  @req:r505
  规则: L1 retrieval domain covers embedding, index ops, truncation, retrieval, search and storage
    检索域能力清单（L1 静态索引）：嵌入运行时（embedding-runtime）、索引运维（embedding-index-ops）、MRL 截断（embedding-mrl-truncation）、检索与缓存（retrieval-and-cache）、全局搜索（global-search）、数据与存储（data-and-storage）。嵌入结果 MUST 先落索引再被检索消费；缓存失效由 [[索引纪元]] 表达。

  @req:r506
  规则: L1 generation domain covers prompt presets, generation, guardrails and UI envelope
    对话生成域能力清单（L1 静态索引）：提示词预设（chat-prompt-presets）、生成核心（generation-core）、预设与约束（generation-presets-and-constraints）、观测与护栏（generation-observability-and-guardrails）、类型化生成框架（typed-generation-framework）、UI 信封（chat-ui-envelope）。生成结果 MUST 以稳定事件信封回到前端，不得绕过 [[SSE 事件流]] 语义。

  @req:r507
  规则: L1 research and studio domain covers runs, reports, outputs, slides and rendering
    研究与工作室域能力清单（L1 静态索引）：研究运行（deep-research-runtime）、研究界面（deep-research-ui）、工作室输出类型（studio-output-types）、幻灯片工作流（studio-slides-workflow）、幻灯片插件（slides-workflow-plugins）、渲染与导出（output-rendering-and-typing）。研究运行 MUST 以 [[研究运行]] 状态机收束；工作室输出 MUST 由动态工具列表驱动。

  @req:r508
  规则: L1 workspace domain covers shell, panels, commands, API contract and frontend base
    工作区域能力清单（L1 静态索引）：工作区核心（workspace-ui-core）、工作区面板（workspace-ui-panels）、命令注册表（workspace-command-registry）、API 契约（workspace-api-contract）、前端基座（web-ui-foundation）、Eden 迁移（frontend-eden-migration）。面板交互 MUST 经稳定命令入口与契约面，不得直连未规格化端点。

  @req:r509
  规则: L1 platform domain covers architecture, plugins, config, client generation and quality gates
    平台域能力清单（L1 静态索引）：结构边界（architecture-core）、插件与代理装配（architecture-plugin-and-agent）、配置治理（configuration-governance）、客户端生成（openapi-and-client-generation）、仓库卫生（public-repo-hygiene）、质量与回归（quality-and-regression）、BDD 套件（bdd-test-harness）。平台域不进入 L0 业务主干，由 L0 的「平台治理」节点承接。
