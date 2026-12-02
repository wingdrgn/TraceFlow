# TraceFlow Project Rules

These are the human-approved project rules. Agents may suggest additions, but must not make a proposed rule official until a human confirms it.

## Code and architecture

- Prefer clear names and structure. Avoid comments unless they explain a non-obvious business constraint, complex logic, or essential usage guidance.
- Reuse existing UI components, utilities, queries, permissions, and localization implementations. Avoid duplicate implementations.
- Preserve module responsibilities and dependency boundaries. Before editing, inspect the relevant pages, components, Server Actions, queries, domain logic, and data structures.
- When changing data structures, review the schema, migrations, types, seed data, queries, and write paths together.

## Security and data writes

- Validate user identity, permissions, and input on the server for every write operation.
- Record audit events according to existing project conventions.

## UI and localization

- When changing UI text, check both Chinese and English messages.
- Do not hard-code status labels or colors in pages.

## Change and verification workflow

- Understand the current implementation and call paths before coding. Do not invent project behavior.
- Ask the user when a material ambiguity in requirements, data relationships, or permission boundaries could change the implementation. Resolve minor choices with a reasonable default and state the assumption.
- Keep changes focused. Avoid unrelated refactoring and duplicated logic.
- Run `pnpm lint` and `pnpm typecheck` after code changes. Run additional project verification when the change requires it, and report results and unverified areas.
- Do not commit or push Git changes without authorization.

## Rule changes

- When an issue reveals a possible new project-wide constraint, describe the failure mode, affected code, proposed rule, scope, and candidate automated check.
- Wait for human confirmation before adding the proposal to this file or to automated enforcement.
- Once approved, update this file and the corresponding ESLint, AI Guard, test, hook, or CI configuration as applicable.

## Enforcement target

The current repository includes a `quality` CI job that runs `pnpm lint` and `pnpm typecheck` on pushes and pull requests once committed. It is not a required branch check until branch protection is configured. Local enforcement has these limits:

- ESLint checks source code under `src/` through `pnpm lint`.
- The Codex Stop hook runs both checks when source files have uncommitted changes, after Codex trusts the hook.
- Repository branch protection must mark `quality` as required for merge blocking. The local hook does not provide that merge gate.
