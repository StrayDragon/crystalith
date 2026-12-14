# language: zh-CN
# purpose: 定义 Crystalith 的系统分层图谱：L0 端到端主干与 L1 域级能力索引。L0 用主干级核心节点表达产品主干并以 @nodes 引用下钻 L1；L1 按域分组把 38 个能力规格挂到图上。L2 能力细节与 L3 规则层只评估不强行升表，实现细节留在各能力规格与源码。

功能: system-backbone

  @req:r503
  规则: L0 backbone spans platform, workspace, ingestion, retrieval, generation and studio
    端到端主流程为：平台治理 → 工作区装配 → 来源导入 → 解析与摘要 → 索引与嵌入 → 检索与缓存 → 对话生成 →（追问回流检索；发起研究进入研究运行；发起工作室任务进入工作室输出）→ 收束。每个节点 MUST 通过 @nodes 引用列下钻到对应 L1 域图；节点 MUST 保持主干级粒度，避免主干图退化为能力清单。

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
        | 研究运行 | 收束 | [结束] |
        | 工作室输出 | 收束 | [结束] |

    @nodes
    场景大纲: 主干节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准 |
        | 平台治理 | 流程 | @req:r509 | 平台 | 平台装配与门禁（非业务能力节点） | 门禁绿 |
        | 工作区装配 | 流程 | @req:r508 | 前端 | 工作区外壳与面板装配 | 工作区可用 |
        | 来源导入 | 流程 | @req:r504 | 服务端 + 前端 | 上传、URL 与连接器导入 | 来源落库 |
        | 解析与摘要 | 流程 | @req:r504 | 服务端 | 解析、摘要与转换 | 解析完成 |
        | 索引与嵌入 | 流程 | @req:r505 | 服务端 | 嵌入、索引运维与 MRL 截断 | 索引可检索 |
        | 检索与缓存 | 流程 | @req:r505 | 服务端 | 检索策略、缓存与全局搜索 | 结果稳定 |
        | 对话生成 | 流程 | @req:r506 | 服务端 + 前端 | 提示词预设、生成与事件信封 | 回答落地 |
        | 研究运行 | 流程 | @req:r507 | 服务端 + 前端 | ResearchRun 编排与研究 Lab | Run 收束 |
        | 工作室输出 | 流程 | @req:r507 | 服务端 + 前端 | 输出类型、幻灯片与渲染导出 | 输出落库 |

  @req:r504
  规则: L1 source domain covers import, extraction, parsing, summary and governance
    来源域能力索引：文件上传与 URL 导入（source-ingestion-upload-and-url）、网页提取（web-extractor-plugins）、文件解析（parser-plugins 与 source-ingestion-core）、摘要与转换（source-ingestion-summary-and-conversion）、来源管理与标签（source-ingestion-management-and-tags）、外部连接器（source-connectors）。三入口（文件、URL、连接器）MUST 汇聚到摘要与转换，再进入管理。

    @flow
    场景大纲: 来源域推进
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 上传文件 | 文件解析 |
        | [开始] | 导入 URL | 网页提取 |
        | [开始] | 连接外部源 | 外部连接器 |
        | 文件解析 | 生成摘要 | 摘要与转换 |
        | 网页提取 | 生成摘要 | 摘要与转换 |
        | 外部连接器 | 生成摘要 | 摘要与转换 |
        | 摘要与转换 | 管理标签 | 来源管理 |
        | 来源管理 | 收束 | [结束] |

    @nodes
    场景大纲: 来源域节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准 |
        | 文件解析 | 流程 |  | 服务端 | parser 插件解析（parser-plugins） | 解析成功 |
        | 网页提取 | 流程 |  | 服务端 | 提取器链与回退（web-extractor-plugins） | 提取成功 |
        | 外部连接器 | 流程 |  | 服务端 | 外部来源同步（source-connectors） | 同步完成 |
        | 摘要与转换 | 流程 |  | 服务端 | 摘要、转换与 chunk 落库（source-ingestion-summary-and-conversion） | 摘要落库 |
        | 来源管理 | 流程 |  | 服务端 + 前端 | 来源列表与标签治理（source-ingestion-management-and-tags） | 标签生效 |

  @req:r505
  规则: L1 retrieval domain covers embedding, index ops, truncation, retrieval, search and storage
    检索域能力索引：嵌入运行时（embedding-runtime）、索引运维（embedding-index-ops）、MRL 截断（embedding-mrl-truncation）、检索与缓存（retrieval-and-cache）、全局搜索（global-search）、数据与存储（data-and-storage）。嵌入结果 MUST 先落索引再被检索消费；缓存失效由 [[索引纪元]] 表达。

    @flow
    场景大纲: 检索域推进
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 嵌入文本 | 嵌入生成 |
        | 嵌入生成 | 写入索引 | 索引运维 |
        | 索引运维 | 截断维度 | MRL 截断 |
        | MRL 截断 | 检索 | 检索与缓存 |
        | 检索与缓存 | 全局搜索 | 全局搜索 |
        | 全局搜索 | 落库 | 数据存储 |
        | 数据存储 | 收束 | [结束] |

    @nodes
    场景大纲: 检索域节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准 |
        | 嵌入生成 | 流程 |  | 服务端 | 嵌入调用与批处理（embedding-runtime） | 向量生成 |
        | 索引运维 | 流程 |  | 服务端 | 建索引、重建与诊断（embedding-index-ops） | 索引可检索 |
        | MRL 截断 | 流程 |  | 服务端 | 维度截断与归一（embedding-mrl-truncation） | 维度生效 |
        | 检索与缓存 | 流程 |  | 服务端 | 检索策略、RRF 与缓存（retrieval-and-cache） | 结果稳定 |
        | 全局搜索 | 流程 |  | 服务端 + 前端 | 全局范围搜索（global-search） | 搜索可用 |
        | 数据存储 | 流程 |  | 服务端 | SQLite 与向量存储（data-and-storage） | 落库成功 |

  @req:r506
  规则: L1 generation domain covers prompt presets, generation, guardrails and UI envelope
    对话生成域能力索引：提示词预设（chat-prompt-presets）、生成核心（generation-core）、预设与约束（generation-presets-and-constraints）、观测与护栏（generation-observability-and-guardrails）、类型化生成框架（typed-generation-framework）、UI 信封（chat-ui-envelope）。生成结果 MUST 以稳定事件信封回到前端，不得绕过 [[SSE 事件流]] 语义。

    @flow
    场景大纲: 对话生成域推进
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 选择预设 | 提示词预设 |
        | 提示词预设 | 生成 | 生成核心 |
        | 生成核心 | 校验 | 生成约束 |
        | 生成约束 | 观测 | 护栏与观测 |
        | 护栏与观测 | 类型化输出 | 类型化框架 |
        | 类型化框架 | 封装事件 | UI 信封 |
        | UI 信封 | 收束 | [结束] |

    @nodes
    场景大纲: 对话生成域节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准 |
        | 提示词预设 | 流程 |  | 服务端 | 预设与系统提示装配（chat-prompt-presets） | 预设生效 |
        | 生成核心 | 流程 |  | 服务端 | 问答生成与检索前置（generation-core） | 回答生成 |
        | 生成约束 | 流程 |  | 服务端 | 预设与输出约束（generation-presets-and-constraints） | 约束生效 |
        | 护栏与观测 | 流程 |  | 服务端 | 可观测与护栏（generation-observability-and-guardrails） | 指标可查 |
        | 类型化框架 | 流程 |  | 服务端 | 类型化生成框架（typed-generation-framework） | 结构校验通过 |
        | UI 信封 | 流程 |  | 前端 | 消息与 UI 状态信封（chat-ui-envelope） | 前端可渲染 |

  @req:r507
  规则: L1 research and studio domain covers runs, reports, outputs, slides and rendering
    研究与工作室域能力索引：研究运行（deep-research-runtime）、研究界面（deep-research-ui）、工作室输出类型（studio-output-types）、幻灯片工作流（studio-slides-workflow）、幻灯片插件（slides-workflow-plugins）、渲染与导出（output-rendering-and-typing）。研究运行 MUST 以 [[研究运行]] 状态机收束；工作室输出 MUST 由动态工具列表驱动。

    @flow
    场景大纲: 研究与工作室域推进
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 发起研究 | 研究运行 |
        | 研究运行 | 收束报告 | 研究界面 |
        | 研究界面 | 生成输出 | 工作室输出类型 |
        | 工作室输出类型 | 生成幻灯片 | 幻灯片工作流 |
        | 幻灯片工作流 | 插件化 | 幻灯片插件 |
        | 幻灯片插件 | 渲染导出 | 渲染与导出 |
        | 渲染与导出 | 收束 | [结束] |

    @nodes
    场景大纲: 研究与工作室域节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准 |
        | 研究运行 | 流程 |  | 服务端 | ResearchRun 编排与状态机（deep-research-runtime） | Run 收束 |
        | 研究界面 | 流程 |  | 前端 | 研究 Lab 与报告（deep-research-ui） | 报告可见 |
        | 工作室输出类型 | 流程 |  | 服务端 + 前端 | 动态输出类型集合（studio-output-types） | 类型可发现 |
        | 幻灯片工作流 | 流程 |  | 服务端 | draft 三阶段与 SSE（studio-slides-workflow） | 阶段可恢复 |
        | 幻灯片插件 | 流程 |  | 服务端 | slides workflow 插件契约（slides-workflow-plugins） | 插件可用 |
        | 渲染与导出 | 流程 |  | 前端 | 输出渲染与导出（output-rendering-and-typing） | 渲染通过 |

  @req:r508
  规则: L1 workspace domain covers shell, panels, commands, API contract and frontend base
    工作区域能力索引：工作区核心（workspace-ui-core）、工作区面板（workspace-ui-panels）、命令注册表（workspace-command-registry）、API 契约（workspace-api-contract）、前端基座（web-ui-foundation）、Eden 迁移（frontend-eden-migration）。面板交互 MUST 经稳定命令入口与契约面，不得直连未规格化端点。

    @flow
    场景大纲: 工作区域推进
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 装配外壳 | 工作区核心 |
        | 工作区核心 | 装配面板 | 工作区面板 |
        | 工作区面板 | 调用命令 | 命令注册表 |
        | 命令注册表 | 调用 API | API 契约 |
        | API 契约 | 前端基座 | 前端基座 |
        | 前端基座 | 迁移收口 | Eden 迁移 |
        | Eden 迁移 | 收束 | [结束] |

    @nodes
    场景大纲: 工作区域节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准 |
        | 工作区核心 | 流程 |  | 前端 | 外壳、布局与状态切片（workspace-ui-core） | 外壳可用 |
        | 工作区面板 | 流程 |  | 前端 | Sources/Chat/Studio 面板（workspace-ui-panels） | 面板可用 |
        | 命令注册表 | 流程 |  | 服务端 + 前端 | slash 与命令注册（workspace-command-registry） | 命令可执行 |
        | API 契约 | 流程 |  | 服务端 | 版本前缀与统一错误信封（workspace-api-contract） | 契约稳定 |
        | 前端基座 | 流程 |  | 前端 | 组件库与对话框基座（web-ui-foundation） | 基座稳定 |
        | Eden 迁移 | 流程 |  | 前端 | Eden 客户端与类型面（frontend-eden-migration） | 迁移收口 |

  @req:r509
  规则: L1 platform domain covers architecture, plugins, config, client generation and quality gates
    平台域能力索引：结构边界（architecture-core）、插件与代理装配（architecture-plugin-and-agent）、配置治理（configuration-governance）、客户端生成（openapi-and-client-generation）、仓库卫生（public-repo-hygiene）、质量与回归（quality-and-regression）、BDD 套件（bdd-test-harness）。平台域不进入 L0 业务主干，但 MUST 被 L0 的「平台治理」节点下钻引用。

    @flow
    场景大纲: 平台域推进
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 装配结构 | 结构边界 |
        | 结构边界 | 插件装配 | 插件与代理 |
        | 插件与代理 | 配置治理 | 配置治理 |
        | 配置治理 | 生成客户端 | API 生成 |
        | API 生成 | 仓库卫生 | 仓库卫生 |
        | 仓库卫生 | 质量门禁 | 质量门禁 |
        | 质量门禁 | 运行 BDD | BDD 套件 |
        | BDD 套件 | 收束 | [结束] |

    @nodes
    场景大纲: 平台域节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准 |
        | 结构边界 | 流程 |  | 服务端 + 前端 | feature-sliced 与依赖方向（architecture-core） | 边界不破 |
        | 插件与代理 | 流程 |  | 服务端 | 插件注册与 agent 装配（architecture-plugin-and-agent） | 插件可装配 |
        | 配置治理 | 流程 |  | 平台 | 配置 SSOT 与生成物（configuration-governance） | 生成物一致 |
        | API 生成 | 流程 |  | 平台 | OpenAPI 与客户端生成（openapi-and-client-generation） | 客户端同步 |
        | 仓库卫生 | 流程 |  | 平台 | 公开仓库卫生（public-repo-hygiene） | 卫生检查通过 |
        | 质量门禁 | 流程 |  | 平台 | 质量与回归门禁（quality-and-regression） | 门禁绿 |
        | BDD 套件 | 流程 |  | 服务端 | BDD 运行器与步骤（bdd-test-harness） | BDD 通过 |
