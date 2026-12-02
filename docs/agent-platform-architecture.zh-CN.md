# TraceFlow Agent 平台目标架构

> 状态：技术架构定稿，2026-12-02。本文描述目标，不代表依赖、目录、服务或数据库已经落地。当前行为以 [Agent 能力链路](./agent-capability-chains.zh-CN.md) 和 [工程现状规格](../.trellis/spec/engineering/architecture.md) 为准。

## 1. 决策与适用范围

TraceFlow 的目标是以 Agent 执行研发任务，以任务、证据、审批和可追溯产物连接需求、代码与测试。初期采用 TypeScript 单仓库、Next.js Web/API、独立 Node.js Worker、PostgreSQL、pg-boss 与 LangGraph.js。三层是代码职责，不要求拆成三个网络服务。

设计容量假设为单个部署、数十个并发 Run、任务持续数分钟至数小时、关键写入须人工审批。假设不是已验证的产品指标。目标要求浏览器关闭后运行继续，进程崩溃后可恢复，Workspace 数据隔离，并为未来代码执行和多 Agent 协作留下受控入口。

| 方案 | 执行位置的所有者 | 选择 |
| --- | --- | --- |
| PostgreSQL 队列 + LangGraph 检查点 | LangGraph 保存节点进度，pg-boss 投递有限执行片段；Harness 负责对账 | 初期采用，组件较少，但必须实现恢复扫描与副作用幂等 |
| Temporal 工作流 + 活动 | Temporal 保存工作流位置、定时器和消息；PostgreSQL 保存业务事实 | 当跨天审批、大量长任务或复杂子工作流成为明确需求时替换初期调度；不与持久化 LangGraph 同时控制同一 Run |

现有 SQLite、页面驱动 Source 构建和 `/ask` 图是迁移来源，不是目标技术约束。目标初期仍保留 LangGraph 作为有界认知流程。不能把其 checkpoint 或 pg-boss 消息当成业务事实。[LangGraph 节点与恢复语义](https://docs.langchain.com/oss/javascript/langgraph/thinking-in-langgraph)、[Temporal 执行语义](https://docs.temporal.io/durable-execution)。

## 2. 组件关系与状态归属

```mermaid
flowchart LR
  User[用户] --> Web[Next.js UI 与 API]
  Web --> Command[Task 与 Run 命令服务]
  Command --> DB[(PostgreSQL 业务表与 outbox)]
  Outbox[outbox 派发器] --> Queue[pg-boss]
  DB --> Outbox
  Queue --> Worker[独立 Node Worker]
  Worker --> Harness[Harness 运行控制]
  Harness --> Graph[LangGraph Agent 流程]
  Graph --> Gateway[工具调用网关]
  Gateway --> Domain[领域服务与查询]
  Gateway --> Knowledge[知识与来源服务]
  Gateway --> Connectors[外部连接器或隔离执行器]
  Domain --> DB
  Knowledge --> DB
  Graph --> Checkpoint[(PostgreSQL 图检查点)]
  Harness --> DB
```

| 状态 | 唯一所有者 | 约束 |
| --- | --- | --- |
| Task、AgentRun 对外状态、计划版本、审批、产物、审计 | PostgreSQL 业务表及相应领域服务 | Task 与 Run 分离；一次 Task 可有多次 Run；Agent 不能直接改任务状态 |
| 图节点位置、短期观察、恢复所需工作状态 | LangGraph checkpoint | 使用 Workspace 和 Run 组成的固定 thread ID；只保存必要的短期状态，不存密钥 |
| 待投递任务、重试次数、失败队列 | pg-boss | 只负责投递；Run 状态与队列消息不互为事实来源 |
| Source 原件、代码产物等大文件 | 版本化对象存储 | PostgreSQL 保存 Workspace、版本、哈希和授权元数据；当前本地原件待迁移 |
| 检索索引、上下文摘要 | 可重建的派生数据 | 不替代原文、审批或审计 |

所有跨进程调用显式传递 `ActorContext`，不能依赖 Next.js 请求中的 `AsyncLocalStorage`。数据库访问、对象键、checkpoint 和事件均携带 Workspace；服务端在读取和执行时核验成员身份与授权。PostgreSQL RLS 可作为第二道防线，应用服务仍负责业务权限。[PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)。

## 3. A. Agent Architecture

Agent Architecture 负责回答“Agent 如何提出和修正行动”。它不直接调度进程，也不直接连接数据库。

| 模块 | 开发方式 | 输出与边界 |
| --- | --- | --- |
| 定义与版本 | 发布不可变 `AgentDefinition`，固定目标类型、提示词、模型策略、允许工具、知识范围、预算、审批规则和输出 schema | Run 启动时锁定定义及依赖版本；配置编辑不改变进行中的 Run |
| 上下文构建 | 按任务、Workspace 和权限取得有限证据；标注来源、版本及截断原因 | 原文和工具结果作为数据输入，不能修改系统规则或授权 |
| 规划 | 模型提出有界 `PlanStep[]`；确定性验证依赖、能力、预算和验收证据；保存计划修订 | 每步有目标、允许行动和成功条件；失败或资料版本变化才重新规划 |
| 决策循环 | `observe → decide → validate → act → verify`；LangGraph 节点产生结构化 `AgentDecision` | 模型只能提出工具调用、重规划、请求人工、完成或失败；策略节点决定是否执行 |
| 模型网关 | 封装兼容模型或厂商 SDK，规范结构化输出、超时、用量、成本和错误 | 模型供应商不进入业务表和领域服务的类型边界 |
| 复核与评测 | 用领域规则、引用、测试结果和人工反馈检查产物；维护固定任务样例集 | 不把模型自评或隐藏推理作为事实证明 |

短期工作记忆是图状态；Run 事件和产物是过程记忆；带版本与引用的 Source、已审核事实及项目记录是长期知识。摘要保留来源关系，但不能自动发布为事实。初期先做只读任务分析 Agent，再开放经审批的写工具。

## 4. B. Agent Harness

Harness 负责运行生命周期、调度、状态推进和工具调用控制，不决定研发业务规则。

1. API 验证身份、Workspace、Task、Agent 版本和请求幂等键；同一事务写入 `agent_runs` 与 outbox。
2. 派发器将 outbox 事件投递到 pg-boss。重复派发使用稳定 job key；Worker 读取并核对 Run 当前状态。
3. Worker 每次推进有界的一段 LangGraph 图。节点只通过工具网关访问业务能力；完成后记录事件、检查点和下一次投递意图。浏览器只展示状态或提交命令。
4. 每次工具调用重新验证输入、执行身份、Workspace、Agent 授权、预算和审批。读操作可有界重试；写操作以稳定操作键去重；外部结果未知时先查询或转人工处理。
5. 审批绑定 Run、步骤、精确参数摘要、目标版本、审批人和期限。恢复时重查权限与目标版本。取消阻止后续节点；已发生的外部效果由显式补偿处理。
6. 扫描器查找失去心跳的 `running` Run、未派发 outbox 和停留过久的投递状态，按事实记录重新入队。UI 以持久事件流展示进度，OpenTelemetry 串联 API、队列和 Worker；业务审计单独保存。

队列按模型决策、只读工具、写入工具和隔离执行分级，并限制全局及 Workspace 并发。Run 记录步骤、时间、token、费用和输出字节预算。日志、追踪和 checkpoint 不保存密钥或无界原文。LangGraph 在节点边界恢复，节点内外部副作用必须按幂等契约设计。

## 5. C. Agent Environment

Environment 管理 Agent 可用的身份、能力、知识、连接器和协作条件；它向 Architecture 和 Harness 提供受控资源。

| 部分 | 开发方式 |
| --- | --- |
| Agent 与能力目录 | 内置能力以受信任 TypeScript 代码注册；Agent、提示词、工具 schema、模型策略和 Workspace 授权分别版本化。管理入口负责发布和回退，并写审计 |
| 工具网关 | 提供唯一调用入口。工具定义包含 ID、版本、Zod 输入输出、效果等级、权限、超时、重试与幂等规则。实际执行身份的权限和 Agent 授权取交集 |
| 知识 | 先用 PostgreSQL 全文检索、结构化关系和固定 SourceVersion 引用；用户审核的事实与候选分开。建立检索评测集后，确有语义召回缺口再引入 pgvector，检索先限定 Workspace 和版本。[pgvector 过滤说明](https://github.com/pgvector/pgvector) |
| 扩展 | 内部工具调用领域服务；Git/CI/Jira 等外部能力通过审核过的连接器或 MCP 适配器接入。MCP 工具描述不授予权限，凭据按 Workspace 和用途绑定 |
| 多 Agent | 由一个协调 Agent 创建有界子 Run。子 Agent 有独立目标、输入输出 schema、能力、预算、深度和产物；父 Run 负责汇总，领域服务负责最终 Task 转换 |
| 代码执行环境 | 在允许模型生成命令前，使用一次性隔离执行环境、固定镜像、限额、受控网络、临时凭据和产物哈希；不在 Next.js 或 Worker 主机直接执行模型生成的 shell |

## 6. 核心接口草案

以下是设计契约，不是已创建的 TypeScript 文件。ID 类型在落地时统一为持久化标识符，并通过 Zod 在进程边界校验。

```ts
import { z } from "zod";

type RequestContext = {
  workspaceId: string;
  userId: string;
};

type AgentDefinition = {
  id: string;
  version: number;
  promptVersion: string;
  modelPolicyId: string;
  allowedToolIds: string[];
  knowledgeScopes: string[];
  approvalPolicyId: string;
  outputSchemaId: string;
  maxSteps: number;
  maxTokens: number;
  maxCostUsd: number;
  maxDurationMs: number;
};

type PlanStep = {
  id: string;
  objective: string;
  allowedToolIds: string[];
  successCriteria: string;
  dependsOn: string[];
};

type ActorContext = {
  workspaceId: string;
  initiatingUserId: string;
  agentDefinitionId: string;
  agentVersion: number;
  runId: string;
  principal: { kind: "user"; userId: string } | { kind: "service"; grantId: string };
  grantedCapabilityIds: string[];
};

type AgentDecision =
  | { kind: "tool"; toolId: string; input: unknown; planStepId: string }
  | { kind: "replan"; steps: PlanStep[]; reason: string }
  | { kind: "human"; proposedActionId: string }
  | { kind: "complete"; artifactId: string; evidenceIds: string[] }
  | { kind: "fail"; reason: string };

type ToolDefinition<Input, Output> = {
  id: string;
  version: number;
  inputSchema: z.ZodType<Input>;
  outputSchema: z.ZodType<Output>;
  effect: "read" | "internal_write" | "external_write" | "execute";
  requiredPermission: string;
  approvalPolicyId: string | null;
  timeoutMs: number;
};

type ToolObservation =
  | { kind: "succeeded"; output: unknown; evidenceIds: string[] }
  | { kind: "needs_approval"; approvalId: string }
  | { kind: "retryable_failure"; errorCode: string }
  | { kind: "permanent_failure"; errorCode: string };

interface RunController {
  start(ctx: RequestContext, taskId: string, agentDefinitionId: string, agentVersion: number, requestKey: string): Promise<string>;
  approve(ctx: RequestContext, approvalId: string, decision: "approve" | "reject"): Promise<void>;
  cancel(ctx: RequestContext, runId: string): Promise<void>;
}

interface ToolGateway {
  invoke(ctx: ActorContext, call: {
    toolId: string;
    toolVersion: number;
    stepId: string;
    input: unknown;
    operationKey: string;
  }): Promise<ToolObservation>;
}

interface TaskCommandService {
  transition(ctx: ActorContext, taskId: string, expectedRevision: number, command: unknown): Promise<void>;
}
```

`RequestContext` 由 API 在验证当前用户后构造。Harness 创建 Run 后，从持久授权与固定版本构造 `ActorContext`；它不从模型输出或客户端字段直接信任。后台运行若不能继续借用发起人的权限，必须有明确、可撤销、限定 Workspace/能力/期限的服务身份。工具返回结构化成功、待审批、可重试失败或永久失败，并附可审查的证据标识。

## 7. 目标目录与现有代码映射

保持现有单仓库，不提前拆成多包。下表的“目标”路径尚未创建；迁移时按职责移动，并在每一步维持旧行为。

| 目标目录 | 所属层与责任 | 当前代码来源或协作者 |
| --- | --- | --- |
| `src/lib/agent/contracts/` | 跨层 Zod schema、ID、事件和接口；不承载业务执行 | 现有 `src/lib/types.ts`、分散在 Agent/Ask 模块内的类型 |
| `src/lib/agent/architecture/` | 上下文构建、计划、决策图、复核、模型网关 | `src/lib/agent/source-knowledge.ts`、`src/lib/ask-conversation.ts`、`src/lib/llm.ts` 的相应职责 |
| `src/lib/agent/harness/` | Run 控制、图运行、checkpoint、审批等待、预算、恢复、事件和工具调用控制 | `src/lib/agent/workflow-runtime.ts`、Source/Ask 各自的运行状态逻辑 |
| `src/lib/agent/environment/registry/` | Agent、工具、提示词、模型策略及 Workspace 授权的版本目录 | 当前无通用目录 |
| `src/lib/agent/environment/tools/` | 内部领域工具与外部连接器适配，执行须经 Harness 工具网关 | `src/lib/impact.ts`、`effort.ts`、`regression.ts` 等保持领域规则所有权 |
| `src/lib/agent/environment/knowledge/` | 导入、检索、来源引用、已审核事实的 Agent 接口 | `src/lib/retrieval.ts`、`source-import.ts`、`source-processing.ts` 保持数据职责，逐步抽接口 |
| `src/lib/agent/environment/sandbox/` | 隔离代码执行的适配契约 | 当前无实现；代码 Agent 阶段再落地 |
| `src/lib/tasks/` | Task、分配与状态转换的领域服务；不属于 Agent 图 | 当前 `src/app/(app)/tasks/actions.ts`、`src/lib/queries/tasks.ts` |
| `src/lib/db/postgres/` | PostgreSQL 连接、迁移、Workspace scoped repository、outbox | 当前 `src/lib/db/` 的 SQLite 实现；需跨层迁移 |
| `src/worker/` | 独立 Node 进程入口、pg-boss 消费、派发与恢复扫描 | 当前不存在，不能借用 Next.js 请求上下文 |
| `src/app/api/agent-runs/` | 经认证的创建、查询、审批和取消 API；不直接运行长任务 | 当前 Source 与 Ask API 是特定流程入口 |

依赖方向：UI/API → Task/Run 应用服务 → Harness → Architecture 与 Environment 接口；Environment 的工具适配器 → 既有领域服务及数据访问。领域服务不反向依赖 Agent。`src/worker/` 与 API 共用契约和应用服务，但使用不同进程入口。Workspace、授权和审计在每个跨层写入点执行，而不是由 UI 或提示词保证。

## 8. 依赖与基础设施清单

以下是后续实施时应加入的清单，本次不安装，也不修改 `package.json`。

| 阶段 | npm package | 职责 |
| --- | --- | --- |
| PostgreSQL 基础 | `pg`、开发依赖 `@types/pg`、`node-pg-migrate` | 连接池、显式 SQL 迁移；保留项目当前 SQL 风格 |
| 后台调度 | `pg-boss` | PostgreSQL 队列、重试和失败队列；目标 Node.js 版本至少 22.12，PostgreSQL 选 17，部署前锁定并验证兼容版本。[官方要求](https://github.com/timgit/pg-boss/blob/master/docs/index.md) |
| 图状态 | `@langchain/langgraph-checkpoint-postgres` | PostgreSQL LangGraph checkpoint；与现有 `@langchain/langgraph`、`@langchain/core` 版本一起验证。[官方实现](https://github.com/langchain-ai/langgraphjs/blob/main/libs/checkpoint-postgres/README.md) |
| 共享原件与产物 | `@aws-sdk/client-s3` | 面向 S3 兼容对象存储的 Source 和产物适配器；本地可用 MinIO |
| 观测 | `@opentelemetry/api`、`@opentelemetry/sdk-node` | API、Worker、工具调用的跨进程追踪；导出器按部署环境选择。[OpenTelemetry JS](https://opentelemetry.io/docs/languages/js/) |
| 扩展阶段 | `@modelcontextprotocol/client` | Git/CI/Jira 等经审核连接器；实施时锁定支持的协议版本，不在基础阶段安装。[官方 SDK](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/packages/client/README.md) |

`pgvector` 是待评测后才考虑的 PostgreSQL 扩展，不是基础阶段的 npm 依赖。保留现有 `zod`、`@langchain/core`、`@langchain/langgraph`。迁移完成前保留 `better-sqlite3` 与 `@langchain/langgraph-checkpoint-sqlite`；不能先删旧链路所需依赖。基础期不引入独立 Redis、专用向量数据库、Kubernetes、任意插件执行框架或第二个 Agent 编排框架。

目标本地环境：Node.js 22.12+、pnpm、PostgreSQL 17、S3 兼容对象存储、一个 Next.js 进程和一个独立 Worker 进程。开发配置应定义 `DATABASE_URL`、对象存储 endpoint/bucket/访问凭据、模型端点与密钥、Worker 并发及预算上限；凭据只在服务端读取。pg-boss 使用独立 schema，业务表和 checkpoint 分开命名，数据库角色区分运行与迁移。后续新增 `dev:web`、`dev:worker`、`db:migrate` 等脚本时，需同时提供可重复的本地启动、种子与故障恢复验证。当前 `.env.local` 和 `pnpm dev` 仍按现有 SQLite PoC 工作。

## 9. 后续实施顺序与验收门槛

此节只规定未来实施顺序，不授权本次修改运行时代码。

1. 固定契约与迁移映射：Task/Run、Agent/Tool/Plan、审批、事件、Workspace 和来源版本。验证旧数据外键、数量和典型追溯路径。
2. 建立 PostgreSQL、对象存储、独立 Worker、outbox、队列和检查点。注入 Worker 崩溃、重复投递、浏览器关闭和审批等待故障，证明无丢失 Run 或重复业务写入。
3. 用只读任务分析 Agent 验证计划、决策、工具网关、证据和预算。再逐条迁移 Source 构建与 `/ask`；旧 Run 先完成或显式建立新 Run 关联，不复制 SQLite checkpoint 字节。
4. 开放经审批的写工具，再建设隔离代码执行和有界子 Agent。每次增加能力都验证 Workspace 越权、版本过期、重复副作用、取消及审计。

当跨天等待、复杂定时器、大量并行子任务或自建恢复协调成本成为主要瓶颈时，评估 Temporal。切换时 Temporal 独占执行位置，LangGraph 只保留无持久副作用的有界决策子图。
