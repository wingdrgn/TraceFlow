# General Ask Q&A

## Goal

Make `/ask` a general question-answering entry point. A question may use model knowledge, authorized Workspace evidence, or both, while showing how the answer was produced.

## Confirmed requirements

- Auto is the default. General questions answer with the configured model without searching or sending private Workspace records.
- Workspace questions use current authorized evidence and retain the existing LangGraph checkpoint path. Explicit `@BA` uses the pinned SDK Agent path.
- Mixed questions may combine general explanation with Workspace evidence, keeping project claims cited and model knowledge labeled.
- Users may explicitly select Auto, General, or Workspace. The server validates the selection.
- Poor lexical matches must not become supporting citations. Display only evidence with valid citation IDs used by a model answer. Reject Workspace model answers that contain no valid citation IDs.
- Show route, model attempted/outcome, model name and evidence use in turn and run details. Support Chinese and English.
- Time-sensitive questions without a connected current source must disclose that current information cannot be verified.
- Preserve per-user and per-Workspace isolation, audits, source revision checks, historical turns, retries, and current Agent version pinning.

## Acceptance criteria

- [x] An unrelated general question uses the model with zero Workspace citations when configured.
- [x] General mode without a working model reports unavailability, rather than citing Workspace snippets.
- [x] Workspace questions retain authorized retrieval and source revision checks.
- [x] A broad term such as `时间` does not turn unrelated order records into support for `中美建交的时间`.
- [x] A mixed question separates general explanation from cited Workspace claims in the verified model response.
- [x] Explicit `@` turns continue to use the pinned requirement Agent.
- [x] Scope, route, model outcome and evidence usage persist in turn records and have Chinese and English UI labels.
- [x] Owner and Workspace boundaries, retry, malformed classifier output and model failures are verified.
- [x] `pnpm lint`, `pnpm typecheck`, relevant Q&A verifier and `git diff --check` pass.

## Technical approach

Add a server-owned, per-turn route decision before ordinary retrieval. Honor explicit scope and Agent mentions first. Use strong deterministic project signals, then a bounded model classifier for ambiguous Auto questions. Invalid or unavailable classification stays in Workspace with a visible reason. General route calls the existing Chat Completions adapter directly. Workspace route keeps LangGraph. Mixed route uses retrieved Workspace evidence and a prompt that separates evidence-backed project facts from model explanation. Persist route and model attempt metadata on the business turn; checkpoints remain execution state only. Improve lexical evidence filtering and citation use.

## Out of scope

- Live web search, streaming, background Worker, write Tools, new general SDK Agent, new vector store and changing Source construction.

## Notes

- Current chain: `src/app/api/ask`, `src/components/features/kb/ask-panel.tsx`, `src/lib/ask-conversation.ts`, `src/lib/retrieval.ts`, `src/lib/llm.ts`.
- Existing design comparison: `/tmp/traceflow-ask-arena-a.md`, `/tmp/traceflow-ask-arena-b.md`; independent judge selected B and A's visible classifier fallback.
- Relevant contracts: `docs/agent-development-contracts.md`, `docs/agent-platform-architecture.md`, `.trellis/spec/engineering/architecture.md`, `.trellis/spec/engineering/workspace-runtime.md`, `.trellis/spec/frontend/index.md`.
- User confirmed the target as general Q&A and authorized implementation on 2026-12-03.

## Verification results

- `pnpm lint`: exit 0, ten pre-existing unused-symbol warnings outside changed files.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0 after the final source edits.
- `pnpm exec node scripts/verify-ask-conversation.cjs`: exit 0. Uses mocked model calls and disposable SQLite data.
- `pnpm exec node scripts/verify-source-processing.cjs`: exit 0.
- `pnpm exec node scripts/verify-workflow.cjs`: exit 0, 2118 checks.
- `git diff --check`: exit 0. No-comments review found zero new comment issues.
- Live provider behavior and browser interaction were not verified. Citation IDs are checked, but semantic claim-to-source entailment is not programmatically proven.
