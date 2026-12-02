# Agent 环境、知识构建与 Workspace 问答

## Goal

定义 TraceFlow 的 Agent 运行环境，把已导入资料的确定性片段转化为可审查、可引用的知识。正式 /ask 只消费当前 Workspace 可用证据，保存对话、运行步骤和固定来源引用。

本任务整合 Agent Environment、全 Source 语义构建、Workspace 对话与主工作流迁移。旧两文件演示入口及其专用测试已移除；本任务只跟踪正式接入的工作流。

## Scope

- Agent Environment 设计区分 Agent、能力、工具、技能、工作流、模型、Run、状态与记忆；说明注册、授权、调用、组合、版本、审计和恢复。docs/agent-environment.zh-CN.md 描述现状与目标，不把未实现的通用能力注册表称为已有功能。
- docs/agent-capability-chains.zh-CN.md 记录当前知识构建与问答的真实节点、技术选择和边界。
- 正式 Source 构建只在用户点击后开始：读取当前版本保存的全部支持文本片段，经 LangGraph read → extract → verify → await_confirmation → publish，保存候选、拒绝理由、进度和节点输入输出。审核前不发布；失败步骤可恢复，无后台 Worker。
- 正式 /ask 经 LangGraph retrieve → validate_evidence → compose → persist，检索当前已发布知识、当前 Source 片段和 Workspace 业务记录，不重读原件。回答、阶段和固定版本/文件/行号引用保存在按用户和 Workspace 隔离的对话中；模型不可用时明确标为本地证据回应。
- Source 与问答运行详情展示真实节点范围、工具结果、模型输出和拒绝原因。模型自评不等于事实证明，用户可沿引用复核原件。
- 资料外发仅发生于用户显式启动知识构建或使用已配置模型问答后。已记录的真实模型验证只使用合成资料。

## Acceptance criteria

- [x] Agent Environment 和第一条知识链路文档明确运行宿主、能力契约、实施顺序及已实现/未实现部分。
- [x] 正式全 Source 构建遍历保存片段，记录候选与拒绝原因；人工审核前不发布，失败后可继续，旧版知识不冒充当前版本。
- [x] /ask 支持新会话、追问、切换、刷新和失败重试；阶段对应持久化操作，引用定位固定原件。
- [x] 运行详情展示 Source/Ask 节点；服务端校验身份、权限、同源写入、Workspace 与对话所有者。
- [x] 合成资料的隔离浏览器完成构建、审核、发布和问答；正式页面样式经浏览器和 CSS 资源检查。
- [ ] 在用户批准的真实资料与模型配置下做业务验收；合成资料验证不能证明真实结论正确。
- [ ] 决定长期是否允许用户或第三方动态安装可执行能力。当前设计按受信任的服务端注册能力推进。

## Historical verification

以下为原任务记录，合并任务时未重新执行应用测试：

- pnpm typecheck、scripts/verify-workflow.cjs、scripts/verify-source-processing.cjs、scripts/verify-ask-conversation.cjs 和 scripts/verify-source-import.cjs 曾通过。工作流最终记录为 2090 项；问答验证覆盖阶段、追问、旧版本排除、引用、所有者与 Workspace 隔离。
- 正式链路以合成资料验证 3 片段、失败续跑、审核前不发布、拒绝候选、发布后问答和运行详情。
- 真实模型脚本使用合成资料完成全 Source 构建；隔离 Chrome 验收显示构建、人工审核发布和正式 /ask 来源引用。未发送已有用户 Source。将 SQLite checkpointer 加入 Next serverExternalPackages 后修复了浏览器运行问题。
- /ask 长对话滚动曾在 1822×1000 和 390×844 视口测量，验证滚动范围及输入框位置。CSS 404 诊断与恢复记录保留在本目录 css-404-analysis.md；scripts/check-dev-css.mjs 曾验证样式 HTTP 200。任务合并阶段的 pnpm lint、pnpm typecheck 与 pnpm build 曾通过。

## 2026-12-02 演示清理验证

- 已移除两文件演示的页面、两个 API、服务模块、组件、两份专用验证脚本和过时设计草案；正式 Source 构建、审核发布、运行详情与 /ask 保留。
- pnpm lint 通过，仍有 10 条既有未使用变量警告；pnpm typecheck 通过。删除路由后先运行 next typegen 并清理三份残留的生成路由类型文件。
- scripts/verify-source-processing.cjs、scripts/verify-workflow.cjs（2068 项）、scripts/verify-ask-conversation.cjs 与 scripts/verify-source-import.cjs 通过；前者已移除对演示服务的调用，继续验证正式流程。
- pnpm build 通过；生成的路由清单不再包含演示页面及 API。未运行真实模型或浏览器交互检查。

## Limits

- 正式构建和问答由页面逐步驱动，关闭页面会暂停；checkpoint 不会自动启动后台恢复。
- 问答仍使用有界关键词检索，未采用向量或 FTS；正文没有逐句独立事实校验。
- 未提供 Git 同步、PDF/DOCX 正文解析、通用 Capability 动态安装、多实例调度或长期运行 Worker。
