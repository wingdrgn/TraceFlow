# TraceFlow Project Development Rules

## Project Overview

TraceFlow is a proof-of-concept platform for end-to-end software delivery traceability. It manages requirements, tasks, code modules, changes, test cases, and regression plans, and links them together.

Its core workflow covers change impact analysis, effort estimation, approval, test change suggestions, regression execution records, and release readiness checks. The project supports multiple Workspaces and provides a knowledge base, source-file import, and knowledge Q&A.

## Technology Stack

Use `package.json` and the current code as the source of truth:

- Node.js: `>=20.19`
- Package manager: pnpm
- Next.js: `15.5.10`, App Router
- React / React DOM: `19.3.1`
- TypeScript: `5.9.3`
- Tailwind CSS: `4.3.4`
- SQLite: accessed through `better-sqlite3` `12.4.1`
- LangChain / LangGraph.js: Agent workflows
- Zod: data validation
- ESLint: `9.x` with `eslint-config-next` `15.5.10`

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

- Understand the current implementation and call paths before coding. Do not invent project behavior.
- Ask the user when a material ambiguity in requirements, data relationships, or permission boundaries could change the implementation. For minor choices that do not block the work, use a reasonable default and state the assumption.
- Keep code simple and clear. Avoid unrelated refactoring and duplicated logic.
- After making changes, run checks relevant to the change and report their results and any unverified areas.
- Apply the [`unslop` skill](.agents/skills/unslop/SKILL.md) to every user-facing reply before sending it. Preserve technical meaning, code identifiers, fixed terminology, and Chinese text when applying its English writing rules.
- Do not commit or push Git changes without authorization.


## Agent Guardrails

Before starting a project task, read `PROJECT_RULES.md`. For development, refactoring, bug-fixing, or code-review work, follow `docs/agent-guardrails-workflow.md` together with any applicable existing Trellis skills. After completing development, run `pnpm lint` and `pnpm typecheck`, and invoke the [`no-comments` skill](.agents/skills/no-comments/SKILL.md) on the changed files or diff as part of the same verification pass. The CI workflow runs both checks on pushes and pull requests once committed. The Codex Stop hook is registered locally but requires Codex hook trust before it runs. The CI job is not a required branch check until repository branch protection is configured.

Do not add a newly discovered issue as a project-wide rule or automated lint rule without human confirmation. First report the issue, proposed rule, scope, and suggested automated check. After human approval, update `PROJECT_RULES.md` and the applicable lint, guard, or test configuration in the same change.
