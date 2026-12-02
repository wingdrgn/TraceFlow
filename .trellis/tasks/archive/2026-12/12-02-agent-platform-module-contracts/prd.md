# Agent platform module scaffold and contracts

## Goal

Establish TraceFlow's complete target module layout and a durable convention for defining Agent roles, runtime configurations, reusable Skills and Tools, and registration. This task creates directory scaffolding and documentation only.

## Confirmed requirements

- Design the whole project structure, including the existing Next.js Web/API entry, business modules, Agent module, and shared infrastructure. Web and Agent are definite; derive business boundaries from current responsibilities.
- Create the agreed target directories without moving or changing existing runtime code.
- Separate Agent definitions, configurations, shared Skills, shared Tools, registries, SDK composition, runtime, and contracts.
- Specify professional field and validation contracts for Agent, Skill, Tool, configuration, and registration, including authorization, Workspace scope, versioning, Agent-as-Tool, handoff, run state, and audit ownership.
- Update `AGENTS.md` and relevant architecture documents; distinguish implemented behavior from target design.
- Describe dependency and technical-layer changes without installing packages or changing `package.json`.
- Use Arena: two independent candidates, rubric, independent judge where possible, synthesis, and final verification.
- Do not commit or push.

## Acceptance criteria

- [x] A coherent target tree covers Web/API, domain modules, Agent modules, and platform modules, and corresponding directories exist in the repository.
- [x] Documentation maps existing code to proposed modules and states which paths are only scaffolding.
- [x] Agent Definition, Configuration, Skill, Tool, Registry, SDK composition, and Run contracts have explicit ownership, required fields, and validation rules.
- [x] Documentation reconciles prior `src/lib/agent/{architecture,harness,environment}` and infrastructure-first target text with the new module-oriented design.
- [x] Dependency plan names current packages and proposed SDK/provider packages without claiming they are installed.
- [x] `AGENTS.md` links the authoritative module and Agent contract documents while keeping current stack accurate.
- [x] `pnpm lint`, `pnpm typecheck`, `git diff --check`, and documentation consistency checks are reported.

## Out of scope

- Installing SDK or database packages; changing the lockfile or package scripts.
- Moving `src/lib`, pages, route handlers, or Server Actions.
- Implementing new Agent, Tool, Skill loader, Worker, queue, or database runtime.

## Grounding

- `PROJECT_RULES.md`, `docs/agent-guardrails-workflow.md`, `.trellis/spec/index.md`, `.trellis/spec/engineering/architecture.md`, `.trellis/spec/product/capabilities.md`.
- `AGENTS.md`, `docs/agent-platform-architecture.md`, `docs/agent-capability-chains.zh-CN.md`, `docs/agent-environment.zh-CN.md`, `package.json`, current `src/app`, `src/components`, and `src/lib`.

## Decision context

OpenAI Agents SDK is the current primary SDK choice for its Tool Calling, Agent-as-Tool, handoffs, run state, and approvals. Its ordinary Agent has no direct repository `SKILL.md` discovery equivalent; product Skill handling must be specified honestly. Existing LangGraph remains for explicit complex flows. The older PostgreSQL/Worker/queue design remains a future infrastructure plan, not a prerequisite for this scaffolding task.

## Arena decision

Two independent read-only designs were compared against complete project boundaries, contract precision, SDK/infrastructure accuracy, minimal scaffold, and documentation consistency. Independent judge scored candidate A 24/25 and B 23/25. Adopt A's distinct regression and storage boundaries, and B's constraint to create only explained directory placeholders without a premature Worker or database implementation. The final contract must assign outward AgentRun state to the Agent runtime application service and keep SDK RunState separate; configurations may narrow but never relax capability or approval bounds. Candidate artifacts are under `/tmp/traceflow-arena-20261202/`.
