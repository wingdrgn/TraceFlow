# TraceFlow Project Development Rules

## Project Overview

TraceFlow is a proof-of-concept platform for end-to-end software delivery traceability. It manages requirements, tasks, code modules, changes, test cases, and regression plans, and links them together.

Its core workflow covers change impact analysis, effort estimation, approval, test change suggestions, regression execution records, and release readiness checks. The project supports multiple Workspaces and provides a knowledge base, source-file import, and knowledge Q&A.

## Technology Stack

Use `package.json` and the current code as the source of truth:

- Node.js: `>=22`
- Package manager: pnpm
- Next.js: `15.5.10`, App Router
- React / React DOM: `19.3.1`
- TypeScript: `5.9.3`
- Tailwind CSS: `4.3.4`
- SQLite: accessed through `better-sqlite3` `12.4.1`
- `@langchain/core` / LangGraph.js: current Agent workflows
- `@openai/agents`: manually invoked BA Agent on `/ask`
- `yaml`: product Skill frontmatter parsing
- Zod: data validation
- ESLint: `9.x` with `eslint-config-next` `15.5.10`

## Target Project and Agent Architecture

The complete target module layout is in [`docs/project-module-architecture.md`](docs/project-module-architecture.md). Existing `src/app` and `src/components` remain the Web/API entry. The first product Agent and a requirements read service now live under `src/agent` and `src/modules`; most runtime code remains under `src/lib`, and `src/platform` remains scaffolding. The [Agent platform design](docs/agent-platform-architecture.md) describes the target and later infrastructure stages. PostgreSQL, Worker, queue, and object storage are not installed.

For new product Agents, follow [`docs/agent-development-contracts.md`](docs/agent-development-contracts.md). Keep Agent definitions, runtime configurations, shared Skills, shared Tools, and versioned registration separate. Definitions set maximum capabilities; configurations select subsets and cannot relax permissions or approvals. Product Skills under `src/agent/skills` are separate from developer-assistant instructions under `.agents/skills`. A Skill never grants Tool or Workspace permissions.

`@openai/agents` runs the read-only BA Agent. Users invoke it with a natural-language `@BA` question on `/ask`; REQ and CR keys are optional. BA identifies a requirement from current Workspace material, then selects traceability or impact analysis through Workspace-scoped Tools and trusted product Skills. Ordinary SDK Agents do not natively discover repository `SKILL.md` files; composition parses the approved Skill and loads only its Markdown body. Only the current BA Agent assets remain executable; completed Ask answers are stored independently. Agent-as-Tool, handoff, SDK session resume, and write Tools remain future work. Ordinary Ask and Source workflows continue through LangGraph. Requirement facts belong to the business module; the Ask turn stores outward status and pinned asset references. Every Tool call must recheck the real actor, Workspace, and permission; existing Ask starts are audited.

## Common Commands

```bash
pnpm install
pnpm dev
pnpm lint
pnpm typecheck
pnpm build
pnpm start
```

Run `pnpm build` before `pnpm start`.

## Code Standards

1. **Avoid comments wherever possible.** Prefer clear names and structure that explain the code. Add comments only when they are necessary to explain a non-obvious business constraint, the reason for complex logic, or essential usage guidance for a custom function. Do not add comments that restate the code, narrate implementation steps, or justify a temporary workaround instead of addressing its root cause.
2. Reuse existing UI components, utilities, queries, permissions, and localization implementations. Avoid duplicate implementations.
3. Preserve existing module responsibilities and dependency boundaries. Before editing, inspect the relevant pages, components, Server Actions, queries, domain logic, and data structures.
4. When changing data structures, review the schema, migrations, types, seed data, queries, and write paths together.
5. Validate user identity, permissions, and input on the server for all write operations, and record audit events according to existing conventions.
6. When changing UI text, check both Chinese and English messages. Do not hard-code status labels or colors in pages.

## Working Principles

- Apply the [`in-your-own-words` skill](.agents/skills/in-your-own-words/SKILL.md) whenever the user presents a request or question. First restate the understood goal and problem, then stop and wait for the user's explicit confirmation. Do not answer, call tools, delegate, or act on that request before confirmation. If the user corrects or adds to the request, restate the revised understanding and wait again. After confirmation, proceed without requesting a second routine approval.
- Understand the current implementation and call paths before coding. Do not invent project behavior.
- Ask the user when a material ambiguity in requirements, data relationships, or permission boundaries could change the implementation. For minor choices that do not block the work, use a reasonable default and state the assumption.
- Keep code simple and clear. Avoid unrelated refactoring and duplicated logic.
- After making changes, run checks relevant to the change and report their results and any unverified areas.
- Read and apply the [`unslop` skill](.agents/skills/unslop/SKILL.md) before every assistant-authored message visible to the user, including progress updates, clarification requests, and final replies. Check each message before sending it, including messages after tool calls or context compaction. Apply its Chinese and English guidance while preserving technical meaning, code identifiers, and fixed terminology.
- Do not commit or push Git changes without authorization.


## Agent Guardrails

Before starting a project task, read `PROJECT_RULES.md`. For development, refactoring, bug-fixing, or code-review work, follow `docs/agent-guardrails-workflow.md` together with any applicable existing Trellis skills. After completing development, run `pnpm lint` and `pnpm typecheck`, and invoke the [`no-comments` skill](.agents/skills/no-comments/SKILL.md) on the changed files or diff as part of the same verification pass. The CI workflow runs both checks on pushes and pull requests once committed. The Codex Stop hook is registered locally but requires Codex hook trust before it runs. The CI job is not a required branch check until repository branch protection is configured.

Do not add a newly discovered issue as a project-wide rule or automated lint rule without human confirmation. First report the issue, proposed rule, scope, and suggested automated check. After human approval, update `PROJECT_RULES.md` and the applicable lint, guard, or test configuration in the same change.
