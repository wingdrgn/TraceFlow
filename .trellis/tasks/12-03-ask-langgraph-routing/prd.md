# Redesign Ask LangGraph routing

## Goal

Design a coherent `/ask` LangGraph chain in which the assistant automatically interprets a question and decides whether to answer from general model knowledge, retrieve current Workspace project records and imported source code, or use both. Users should not have to classify their own question.

## Confirmed requirements

- Ordinary Ask input is a single question; the model or graph makes the routing decision without a required scope selector.
- "Repository content" means current Workspace project records and imported source code, not live files in the host Git working tree.
- Keep authorized Workspace evidence, citations, source revision checks, audit, user ownership, bilingual presentation, and the explicit pinned `@BA` Agent path.
- Clarify what the LLM did, which data it read, and why it selected a branch in the run detail.
- The user separately authorized implementation on 2026-12-03. This task now includes the versioned graph, UI, migration, verification, and current code specs.

## Current implementation and problem

- `src/lib/ask-routing.ts` decides Auto outside the graph using regex signals, then a separate Chat Completions classifier. `src/lib/ask-conversation.ts` enters LangGraph only for Workspace or mixed branches; General uses a separate direct call.
- The Ask UI exposes Auto, General, and Workspace buttons, leaving classification visible as a user responsibility.
- The classifier gets the current question only, so follow-up references and historical context can be misread. An invalid classification falls back to Workspace.
- Imported source chunks and published facts are already scoped by Workspace; no live Git access exists.

## Design acceptance criteria

- [x] Produce at least two independent Arena designs against one rubric and an independent read-only score if capacity allows.
- [x] Give a concrete LangGraph node and conditional-edge diagram, state shape, persistence owner, and retry/checkpoint boundaries.
- [x] Define the behavior for general, Workspace, mixed, ambiguous, follow-up, model failure, no evidence, and explicit `@` turns.
- [x] Explain what is inferred by the model, what deterministic code checks, and where actor/Workspace authorization is enforced.
- [x] Define how evidence relevance, source version, citations, history privacy, model use, and audit are verified.
- [x] Distinguish design from existing implementation, give a migration path and test matrix, and avoid claiming an unverified provider behavior.

## Out of scope

- Live Git working-tree reads, web search, write Tools, or committing/pushing.

## Technical notes

- Existing contracts: `.trellis/spec/engineering/ask-qa.md`, `.trellis/spec/engineering/architecture.md`, `docs/agent-platform-architecture.md`, `docs/agent-development-contracts.md`.
- Existing Ask path: `src/app/api/ask/route.ts`, `src/lib/ask-routing.ts`, `src/lib/ask-conversation.ts`, `src/components/features/kb/ask-panel.tsx`.
- User confirmed the design direction and repository-content scope on 2026-12-03.
- Arena candidates: `/tmp/traceflow-ask-graph-a.md` and `/tmp/traceflow-ask-graph-b.md`; synthesized result: `info.md`. Independent judge chose B as base, 24/25 versus 23/25.
- Implementation added graph version 2 for new turns and preserved version 1 execution for existing turns. No Git commit or push was requested.

## Implementation verification

- `pnpm lint`: passed with 10 existing unused-symbol warnings outside the Ask change.
- `pnpm typecheck`: passed.
- `pnpm exec node scripts/verify-ask-conversation.cjs`: passed with mocked planning and answer calls, checkpoint and retry checks.
- `pnpm exec node scripts/verify-source-processing.cjs`: passed.
- `pnpm exec node scripts/verify-source-import.cjs`: passed.
- `pnpm exec node scripts/verify-workflow.cjs`: passed, 2,123 assertions.
- `node scripts/check-dev-css.mjs`: passed against the existing development server, CSS HTTP 200.
- `git diff --check`: passed.
- Live provider classification and an authenticated browser interaction have not been run. A production build was not run while the shared `.next` directory is in use by `pnpm dev`.
