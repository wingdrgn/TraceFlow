# TraceFlow Agent 能力链路

> 当前代码事实，2026-12-03。本文记录真实节点、输入输出与已知边界。

## 技术方向

| 链路 | 当前实现 |
| --- | --- |
| Source 导入、解码、切段 | 确定性服务端代码；不调用模型或 LangGraph |
| 全 Source 语义构建 | LangGraph.js：每个保存的片段运行 `read → extract → verify`；审核图运行 `await_confirmation → publish` |
| 正式 `/ask` | 普通问题统一使用 LangGraph.js 理解问题并分流；`@BA` 的需求追溯和影响分析使用 Agents SDK。BA 可保存只读影响报告 |

共同的 checkpoint 工厂在 `src/lib/agent/workflow-runtime.ts`，写入业务数据库同目录的 `agent-checkpoints.db`。业务状态、候选、事实和可审查的节点事件仍以 `app.db` 为准。页面展示模型实际输出和工具结果，不展示模型隐藏的内部推理。

Next.js 在服务端外部加载 `@langchain/langgraph-checkpoint-sqlite`，使其原生 SQLite 依赖由 Node 加载。独立 Node 测试不足以验证这项兼容性，还需通过页面或 HTTP 流程运行一次知识构建。

## 资料进入系统

```text
浏览器选择文件/文件夹 → 校验路径与容量 → 保存不可变原件 → SourceVersion
→ 解码支持的 UTF-8 文本 → 确定性切段 → 发布 source_processing_runs
```

原件在 `~/ctf/traceflowStorge/<workspace>/<source>/<version>/...`。SQLite 的 `sources → source_versions → source_files` 保存快照身份、路径和哈希；`source_chunks` 保存片段原文、偏移、行号与处理修订。PDF、DOCX、图片等格式目前仅保存原件。重复快照清单不创建新版本。问答不重新打开或解析原始文件。

## 全 Source 语义知识构建

用户在当前 Source 详情页主动点击“构建知识”。服务固定当前 SourceVersion 和当前 processing run，页面逐片请求以控制单次模型调用量。每个片段由 LangGraph 编排：

| 节点 | 输入范围与输出 |
| --- | --- |
| `read` | 从当前 Workspace 读取指定片段，核对其与文件原文偏移完全一致；记录路径、行范围和实际正文 |
| `extract` | 将编号片段发给已配置模型，取最多 5 条事实、精确原文行号和完整引文；保存原始模型输出 |
| `verify` | 模型检查支持与冲突，服务端再次精确比对版本、片段范围与原文行；把支持或拒绝候选及原因写入 `knowledge_candidates`，原子推进进度 |

全部片段完成后，带 SQLite checkpoint 的审核图在 `await_confirmation` 使用 LangGraph `interrupt()` 暂停。用户勾选支持的候选并点击发布；服务检查权限、当前版本和候选 ID，用 `Command.resume` 恢复 `publish`，只将所选项写入 `knowledge_facts`。未选的支持候选和校验失败候选均保留拒绝原因。审核中断若已写入业务状态但 checkpoint 尚未落盘，发布时会重建中断再恢复。

`agent_runs` 保存版本、处理修订、游标与审核状态；`agent_run_events` 保存阶段；`workflow_node_events` 保存各节点输入范围、模型输出和工具结果。片段失败可从未完成片段重试，无需重新导入。关闭页面会暂停后续片段请求；当前没有后台 Worker。新版本不自动继承旧版知识。正式 `/ask` 只消费当前处理修订中经审核发布的事实。

## 正式问答

普通问题进入统一 LangGraph。`understand` 用模型结合当前问题和最近三轮问题生成结构化计划；`validate_plan` 校验后选择通用、Workspace、混合、澄清或模型不可用分支。通用回答不读取 Workspace，也不发送项目记录。没有模型时，只有明确项目编号能触发本地 Workspace 检索。

```text
提交问题 → load_context → understand → validate_plan
  ├─ 通用 → compose_general → persist
  ├─ 澄清或不可用 → persist
  └─ Workspace 或混合 → retrieve_workspace → lock_evidence → checkpoint 暂停
                           → compose_grounded → persist
```

检索当前版本的 `source_chunks`、已发布的 `knowledge_facts` 和项目记录。checkpoint 只保存证据引用、版本和摘要，不保存资料原文。恢复后重新读取并核对 SourceVersion 与处理修订，过期时限次刷新。模型回答的 Workspace 事实必须用 `[n]` 引用；无效引用会退回本地摘录。运行详情可区分理解问题和生成回答的模型调用。旧版本回合仍由旧执行器继续。

每条回答有运行详情链接。只有对话所有者可查看问答运行详情；Source 运行详情受 Workspace 与 `ai.ask` 权限控制。引用定位固定 SourceVersion、文件和行。现有检索采用 SQLite `LIKE` 加服务端排序，不具备跨语言/同义词/大规模代码库的语义检索质量保证；模型回答也没有逐句程序级事实校验。

`@BA` 新回合固定追溯或影响范围分析能力。影响范围分析可直接接受自然语言问题，REQ、CR 和具体拟议变化均可选。BA 先检索当前 Workspace 的业务记录和已处理 Source，识别需求；无法确定唯一对象时给出澄清选项。随后读取需求显式关联、共享模块/用例的相邻需求，再按需求或变化内容检索当前 Source 片段和已发布事实。Tool 每次核对用户、Workspace 与选定需求。模型只能提出带有效证据编号的待核实假设，直接关联仍只是关系事实。仅有 REQ 时照样生成报告；模型失败时保存有限报告；分析中证据变化时报告标过期。报告在 `/ba/impact/[id]` 向 Ask 回合所有者展示，包含分析要点、逐项候选、路径、证据与覆盖缺口，不回写正式变更影响或审批记录。

## 同批资料验收

`scripts/verify-source-processing.cjs` 在隔离数据库里导入三份文本，检查原文切段、LangGraph 候选和拒绝原因、发布前问答未读取候选、用户确认发布、发布后正式问答读取 `published_knowledge` 和保存原文引用。`scripts/verify-source-processing-live.cjs` 用三份合成资料对已配置模型端点验证相同流程；运行详情页在隔离测试中经过服务端渲染与跨 Workspace 404 检查。
