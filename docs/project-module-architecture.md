# TraceFlow Project Module Architecture

> Status: Target module boundaries, 2026-12-03. The first Requirement Traceability Analyst implementation and requirement read service now occupy parts of `src/agent` and `src/modules`; other new directories contain only documentation and placeholders. Existing business code has not been migrated. For current call paths, see the [current engineering architecture](../.trellis/spec/engineering/architecture.md) and [Agent capability chains](./agent-capability-chains.zh-CN.md).

## 1. Module shape

Keep one Next.js application and one pnpm package for now. `src/app` already contains pages, Server Actions, and Route Handlers; `src/components` contains UI components. Do not create a second `apps/api` yet. Pages and Agent roles do not own business facts. Create a separate Worker deployment entry point when background execution requires it and verify that it can load shared modules independently.

Agent Architecture, Harness, and Environment describe technical responsibilities inside the Agent system. They are not three top-level code packages. The project boundaries are Web entry points, business facts, product Agents, and shared platform adapters.

```text
src/
├── app/                       Existing: Next.js pages, Server Actions, HTTP API
├── components/                Existing: Web UI, design components, localized interactions
├── modules/                   New: business facts, rules, commands, and queries
│   ├── workspaces/            Workspaces, membership, and data scope
│   ├── requirements/          Requirements and traceability relations
│   ├── tasks/                 Task state, assignment, estimates, and commands
│   ├── code/                  Code modules and traceability relations
│   ├── changes/               Changes, impact analysis, and approvals
│   ├── testing/               Test cases, coverage, and test change suggestions
│   ├── regression/            Regression plans, execution records, and release gates
│   └── knowledge/             Documents, Sources, versions, retrieval, and approved facts
├── agent/                     New: product Agents and execution adapters
│   ├── contracts/             Cross-directory contracts for Agents, capabilities, Runs, and context
│   ├── definitions/           Role identity, responsibility, instructions, capability ceiling
│   ├── configurations/        Model, capability composition, budgets, approvals, session policy
│   ├── skills/                Shared product Skills; excludes .agents/skills
│   ├── tools/                 Shared Tools that call business services
│   ├── registry/              IDs and versions of published Agents, Skills, and Tools
│   ├── composition/           Resolve configuration; assemble SDK Agents and delegation
│   ├── runtime/               Run service, model provider, execution state, event adapters
│   └── workflows/             LangGraph processes needing explicit steps
└── platform/                  New: shared technical adapters
    ├── identity/              Sessions and real user identity
    ├── authorization/         RBAC and cross-module authorization mechanisms
    ├── audit/                 Audit writes
    ├── persistence/           Database connection, transaction, migration adapters
    ├── storage/               Source originals and artifact storage adapters
    └── observability/         Logs, traces, and metrics
```

Existing files such as `src/middleware.ts` and `src/lib/i18n` stay in place. This tree defines target ownership; it does not require an immediate migration or imply that SDK integration, business services, or platform adapters already exist.

## 2. Business module boundaries

Divide business modules by **facts, write invariants, and lifecycle**, rather than page count. `tasks` owns Task transitions; an Agent can request a change only through its public command. `knowledge` owns Source, version, and approval facts; Skill instructions cannot publish knowledge. `testing` owns test cases and coverage; `regression` owns regression plans and execution records with a separate lifecycle. `workspaces` owns membership and resource scope; `platform/identity` identifies the signed-in principal, while `platform/authorization` supplies authorization mechanisms. The dashboard is a cross-module read view in the Web layer, so it does not need a business module now.

These are migration targets. Before moving a call path, inspect its write invariants and table relationships. If a rule crosses two business modules, the owner of the state transition coordinates it through the other module's public interface. Business modules must not depend on Agents, SDKs, or Next.js pages.

## 3. Current code to target responsibility

| Current implementation | Target responsibility | Current status |
| --- | --- | --- |
| `src/app/(app)/**/actions.ts`, `src/app/api/**/route.ts` | Keep Web/API entry points; gradually limit them to input, identity, invocation, and response | In place |
| `src/components/features/*`, `src/components/ui/*` | Web presentation; reuse existing components and Chinese/English localization | In place |
| `src/lib/queries/{requirements,tasks,changes,tests,regression,code,docs}.ts` | Public queries of the corresponding business modules | Not moved |
| `src/lib/{impact,effort,regression}.ts` | Deterministic rules in changes, tasks, or regression, based on actual call paths | Not moved; decide case by case |
| `src/lib/{source-import,source-processing,source-chunks,retrieval}.ts` | Source processing and retrieval in knowledge; original file adapters may move to platform/storage | Not moved |
| `src/lib/agent/{source-knowledge,workflow-runtime}.ts`, `src/lib/ask-conversation.ts` | Existing LangGraph responsibilities in agent/workflows and agent/runtime | Not moved; old graphs keep running |
| `src/lib/{auth,session,rbac,workspace,audit,llm}.ts`, `src/lib/db/*` | Identity, authorization, audit, persistence, and model adapters; Workspace membership rules belong in modules/workspaces | Not moved; split by responsibility |

`src/lib` remains the actual location of server-side code. Creating new directories does not justify copying queries, audit logic, or permission checks into them.

## 4. Dependencies and state ownership

```text
src/app ───────────────→ public application interfaces in modules
       └───────────────→ public Run interface in agent/runtime
agent/definitions ─────→ agent/contracts
agent/configurations ──→ stable references in agent/contracts
agent/composition ─────→ definitions + configurations + registry + SDK
agent/tools ───────────→ public application interfaces in modules
agent/workflows ───────→ public module interfaces or controlled Tools
modules ───────────────→ technical adapters in platform
```

`platform` does not depend on Agents. Tools do not import Server Actions, a raw database client, or page components. `agent/definitions` does not instantiate SDK Agents; `agent/composition` assembles published definitions and configurations into runtime instances. Every Tool call must validate the real principal, Workspace, target resource, and permission on the server. Business modules perform and audit writes. See the [Agent development contracts](./agent-development-contracts.md).

Business modules own Tasks, Sources, approvals, and other business records. The `agent/runtime` application service owns external Agent Run status, events, and resume entry points. SDK `RunState`/Session and LangGraph checkpoints are execution details. Each external Run has one top-level executor. A future queue owns delivery attempts only, not business state.

## 5. Gate for physical separation

Add a Worker entry point when background Runs must continue beyond an HTTP request and the independent process packaging and deployment are defined. Consider `apps/web`, `apps/worker`, and `packages/*` when multiple deployment units must share code, release independently, or meet a verified isolation need. Evaluate `apps/api` only when the existing Next.js API cannot serve external clients or independent scaling needs. Future PostgreSQL, queue, and object storage plans are in the [Agent platform target architecture](./agent-platform-architecture.md); they are not prerequisites for this directory scaffold.
