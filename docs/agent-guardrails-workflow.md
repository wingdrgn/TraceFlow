# Agent Guardrails Workflow

This workflow complements `AGENTS.md` and `PROJECT_RULES.md`. Read the project rules before any implementation, refactor, bug fix, or code review.

1. Read relevant `.trellis/spec/` guidance and trace the affected pages, components, Server Actions, queries, domain logic, and data structures before editing.
2. Reuse existing UI components, utilities, permissions, queries, and localization. Keep module boundaries. For data changes, inspect schema, migrations, types, seed data, queries, and write paths together.
3. Validate identity, authorization, and input on the server for writes; record audit events according to project conventions. Check both Chinese and English messages when changing UI text.
4. Run `pnpm lint`, `pnpm typecheck`, and other relevant verification commands; report their exact results. Do not claim CI or the Stop hook passed unless they actually ran.
5. When a new failure mode suggests a project-wide rule, report its evidence, impact, proposed wording, scope, and candidate automated check. Wait for human confirmation before adding it to `PROJECT_RULES.md` or enforcement configuration.
6. After approval, update the project rules and the matching automated check in the same change where feasible.

## Activation state

The Codex Stop check is registered in `.codex/hooks.json` and implemented in `scripts/guardrails/stop-check.mjs`. It runs `pnpm lint` and `pnpm typecheck` when `src/` has uncommitted changes. The project is trusted in the local Codex configuration; the new hook still needs one-time review in Codex `/hooks` before it can run automatically.

The CI workflow defines a `quality` job with both checks. After the workflow is committed and pushed, configure repository branch protection to require `quality` for merges. The Stop hook does not replace this server-side gate.
