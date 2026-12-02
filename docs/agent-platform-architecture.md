# TraceFlow Agent Platform Target Architecture

> Status: Target design, 2026-12-02. The `src/agent`, `src/modules`, and `src/platform` directory scaffolds exist, but code has not moved. OpenAI Agents SDK, PostgreSQL, a Worker, a queue, and object storage are not installed or integrated. Current behavior is defined by [Agent capability chains](./agent-capability-chains.zh-CN.md), the [current engineering architecture](../.trellis/spec/engineering/architecture.md), and `package.json`.

## 1. Decision scope

TraceFlow uses Agents to carry out software delivery tasks, linking requirements, code, and tests through business Tasks, evidence, approvals, and traceable artifacts. Organize the project according to the [project module architecture](./project-module-architecture.md). New roles follow the [Agent development contracts](./agent-development-contracts.md).

The **selected target runtime for ordinary product Agents** is the TypeScript `@openai/agents` SDK. It handles autonomous Tool Calling, Agent-as-Tool, handoffs, and pause/resume. TraceFlow defines roles, runtime configurations, shared Skills and Tools, trusted registration, and business boundaries. Existing LangGraph.js graphs continue to run; use LangGraph for future processes only when explicit steps, branches, or human nodes are needed. An ordinary role does not require a LangGraph sequence graph.

Selecting the SDK does not mean compatibility has been verified. A standard OpenAI SDK `Agent` does not automatically discover product `SKILL.md` files; initially, product code composes trusted Skill instructions. If autonomous file Skill discovery, companion resources, or sandbox execution become requirements, validate `SandboxAgent` or revisit SDK selection. Do not claim those features are already provided by an ordinary Agent. See [OpenAI Agents](https://openai.github.io/openai-agents-js/), [Agent-as-Tool and handoffs](https://openai.github.io/openai-agents-js/guides/multi-agent/), and [Sandbox Skills](https://openai.github.io/openai-agents-js/guides/sandbox-agents/concepts/).

| Candidate | Assessment for TraceFlow |
| --- | --- |
| OpenAI Agents SDK | Direct primitives for Tools, Agent-as-Tool, and control-transfer handoffs fit multiple roles. File-based Skills need a controlled adapter or sandbox mode. Selected target, subject to integration validation. |
| Deep Agents SDK | Strong native `SKILL.md` and subtask delegation, but a `task` sub-Agent returning to its parent is not equivalent to a handoff that transfers conversation control. |
| LangChain `createAgent` | Quickly supplies a model/Tool loop and is close to existing LangGraph. Product Skill composition and role handoff still need additional conventions. |
| Mastra | Provides Agents, Skills, and multi-Agent features, but adds a second workflow runtime and set of conventions beside existing LangGraph. Not selected now. |

This choice replaces the earlier idea that every Agent must run through custom LangGraph planning and decision nodes. Architecture, Harness, and Environment below are responsibility views, not three frameworks or network services that TraceFlow must build.

## 2. A. Agent Architecture: how roles act

`AgentDefinition` describes identity, responsibility, input/output contracts, and a capability ceiling. `AgentConfiguration` selects the model, Skills, Tools, callable Agents, handoff targets, budgets, and approval policy. A configuration may select only within the definition's ceiling; it cannot expand role or platform permission. The registry pins published versions, and composition assembles them into an SDK Agent. See the [Agent development contracts](./agent-development-contracts.md) for fields, publication validation, and reuse rules.

The SDK model/Tool loop chooses the next step in an open-ended task. A model proposes Tool calls; controlled Tools invoke business services. Deterministic code enforces domain rules, evidence checks, and write invariants. A Skill is reusable instruction, not permission or an executable program. Collaboration has two distinct modes: `agent.asTool()` returns a subtask result while the parent retains control; `handoff` transfers conversation control to another Agent. Both references pin the target version and recheck identity, Workspace, capability, and budget.

Short-lived execution state lives in SDK `RunState`/Session or existing LangGraph checkpoints. Store business events and artifacts separately. Long-lived knowledge retains SourceVersion, review state, and evidence references. Model self-assessment, summaries, and hidden reasoning are not business facts.

## 3. B. Agent Harness: execution and control

The SDK supplies the Agent loop, Tool Calling, handoffs, approval interruption, and resume primitives. TraceFlow's `agent/runtime` application service owns product-level Run creation, version snapshots, events, cancellation, resumption, and links to business records. It does not recreate a generic Agent decision loop. A server entry point validates the principal, Workspace, target resource, and request idempotency key. Each Tool execution revalidates permission, arguments, approval, budget, and target version. Business modules deduplicate writes using stable operation keys and record audits.

An external Run has one top-level executor. SDK `RunState`/Session resumes SDK execution; a LangGraph checkpoint resumes graph working state. They must not both control the same execution segment. Existing Source building and `/ask` continue using their current LangGraph graphs. If a future Graph node invokes an SDK Agent, the nested call must not create a competing external Run state.

Today, Next.js pages or APIs drive execution. Closing the page can stop later Source-building steps; there is no background Worker. Add an independent Worker, persistent Run commands, outbox, queue, and recovery scan when execution must survive browser closure or process failure. A Worker receives explicit execution context; it cannot borrow a Next.js request session or AsyncLocalStorage. Verify TypeScript paths and server-only modules in the independent process.

## 4. C. Agent Environment: capabilities and isolation

`src/agent/{definitions,configurations,skills,tools,registry,composition,runtime,workflows}` is the target product Agent area. `src/modules` owns business facts for Tasks, Sources, changes, testing, and regression. `src/platform` supplies identity, authorization, audit, database, storage, and observability adapters. Shared Tools access data through public business module interfaces. Product `skills/` are separate from development-assistant `.agents/skills/`. See the [project module architecture](./project-module-architecture.md) for the full tree and current-code mapping.

Effective capability is the intersection of the definition ceiling, enabled configuration, real principal permission, Workspace resource scope, and Tool requirements. Agent-as-Tool and handoff can preserve or narrow authorization, never broaden it. MCP and future Git/CI/Jira connectors provide call protocols, not new permission. If model-generated code execution becomes necessary, use a separate sandbox with resource and network limits and temporary credentials. Do not execute model-generated shell commands on the current Next.js or Worker host.

## 5. State ownership

| State | Owner | Current / target |
| --- | --- | --- |
| Tasks, Sources, approvals, tests, regression, audits, artifacts | Corresponding business module application services and business database | SQLite now; future database migration is separate work |
| External Agent Run status, events, version manifest, resume entry point | `agent/runtime` application service | Scattered across current flows; target is unified |
| SDK Agent conversation and execution resume | OpenAI SDK `RunState`/Session | Not integrated; cannot replace business records |
| Explicit process node position | LangGraph checkpoint | Existing SQLite checkpoint; graph use only |
| Delivery, retries, and dead letters | Future queue | Not integrated; cannot replace Run status |
| Source originals and large artifacts | Local directory now; future versioned object storage | Structured authorization and version metadata remain in the business database |

Pass server-constructed principal, Workspace, Run, and capability context explicitly across process boundaries. Record evidence versions and references. Keep secrets out of events, checkpoints, and model input. Future PostgreSQL RLS may add a second layer of Workspace isolation; application authorization remains mandatory.

## 6. Dependencies and implementation stages

| Stage | Dependency or infrastructure | Responsibility and integration gate |
| --- | --- | --- |
| Installed now | `@langchain/core`, `@langchain/langgraph`, `@langchain/langgraph-checkpoint-sqlite`, `zod`, `better-sqlite3` | Existing explicit graphs, SQLite business data, validation; `package.json` is authoritative |
| New role SDK integration | Planned `@openai/agents` | Tools, Agent-as-Tool, handoffs, RunState/Session; first validate Tool Calling, streaming, approval resume, and Workspace denial with the current compatible model endpoint |
| Model adapter | Candidate SDK `OpenAIProvider({ baseURL, apiKey, useResponses: false })` | Current default is DeepSeek-compatible Chat Completions; existing `src/lib/llm.ts` is not an SDK model instance. See [model configuration](https://openai.github.io/openai-agents-js/guides/models/). |
| PostgreSQL foundation | Planned `pg`, development dependencies `@types/pg` and `node-pg-migrate` | Connection, explicit migrations, Workspace-scoped queries; verify in stages against existing SQLite |
| Independent background execution | Planned `pg-boss` and independent Worker | Design Run/outbox/queue and test injected failures when long tasks and recovery enter implementation scope |
| Graph checkpoint migration | Planned `@langchain/langgraph-checkpoint-postgres` | Only for flows still using LangGraph; validate compatibility with installed LangGraph/Core versions |
| Shared large files | Planned `@aws-sdk/client-s3` and S3-compatible object storage | Integrate when multiple processes must share Source originals and artifacts |
| Observability | Planned `@opentelemetry/api` and `@opentelemetry/sdk-node` | Cross-process tracing; business audit remains separate |
| Extensions | Select MCP client dependency after fixing protocol version; `pgvector` after retrieval evaluation | Choose only when a real connector or semantic recall gap exists |

Current `package.json.engines` is `>=20.19.0`; OpenAI Agents SDK officially supports Node.js 22+. When installing the SDK, align and verify local, CI, deployment-image, and package engine versions in the same change. A local Node version does not prove deployment compatibility. See [supported environments](https://openai.github.io/openai-agents-js/guides/troubleshooting/).

The earlier PostgreSQL 17, pg-boss, object storage, and independent Worker plan remains a later infrastructure direction. **None is a prerequisite for defining the first SDK Agent or creating directories.** At integration time, recheck actual package versions, Node/PostgreSQL compatibility, and local startup configuration. The queue owns delivery, Graph/SDK owns execution working state, and the business database owns facts. If multi-day approvals and many complex subworkflows make custom recovery coordination too costly, evaluate Temporal. Do not let two persistent orchestrators control one Run position.

## 7. Staged delivery and acceptance

1. Current stage: create the full module directory scaffold and Agent contracts; distinguish current and target architecture without changing runtime code or dependencies.
2. SDK vertical validation: use one read-only role with the current model endpoint to verify Tool Calling, Agent-as-Tool, handoff, Skill instruction composition, budget, pause/resume, and Workspace denial. Record required Node and package versions.
3. Business service migration: move commands and queries shared by Web entry points and Agent Tools into `modules/*` one call path at a time. Preserve SQLite behavior initially; verify audit, permission, evidence, and existing graph regression.
4. Background execution and storage: when continuous execution is required, add Worker, persistent Run/outbox/queue. Validate historical data, crash recovery, and side-effect idempotency separately from database and object storage migration.
5. Write Tools and bounded collaboration: after read-only paths stabilize, enable approved writes, multiple Agents, and possible isolated execution. Verify stale versions, narrowed permission, handoff loops, cancellation, and audit.
