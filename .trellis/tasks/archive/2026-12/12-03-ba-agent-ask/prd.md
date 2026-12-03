# BA Agent in Workspace Ask

## Goal

Introduce the first product Agent using OpenAI Agents SDK. A user explicitly invokes `@BA` in the existing Ask page to analyze a requirement's delivery traceability using current Workspace records.

## Confirmed requirements

- Add the SDK dependency and update `AGENTS.md` to distinguish newly implemented BA behavior from target architecture.
- Keep Agent definition, configuration, Skill, Tool, registry, and composition in separate `src/agent` areas.
- Implement one useful BA capability grounded in existing requirements, Tasks, code links, and test links.
- Invoke through a manual `@` selection in the existing AI Q&A page. Ordinary questions continue through the existing LangGraph flow.
- Reuse existing authentication, Workspace scope, Ask persistence, audit, and bilingual UI conventions.
- Use Arena to compare two candidates before implementation.

## MVP decision

The first BA capability is read-only requirement traceability analysis. It requires an explicit requirement key (for example, `@BA REQ-001 analyze traceability`), identifies current links and gaps, and proposes next steps without mutating business records. A missing model key retains a clearly labeled local result. The selected Agent and pinned asset versions are persisted on the Ask turn; ordinary turns continue through LangGraph.

## Acceptance criteria

- [x] `@BA` is discoverable and selectable in the Ask composer; the selection is persisted and cannot be spoofed into another Agent.
- [x] SDK executes the BA role and a registered read-only Tool when configured; normal Ask still uses LangGraph.
- [x] Tool data is scoped to the initiating user's Workspace, with server-side permission checks on every execution.
- [x] Result shows requirement evidence and useful gap analysis, with valid citations; no invented state changes.
- [x] No-key and model-failure behavior is clear and useful; retries preserve selected Agent.
- [x] Chinese and English UI labels are present.
- [x] Relevant isolated checks, lint, typecheck, and diff check pass.

## Out of scope

- BA writes, automatic invocation, arbitrary Agent handoff, autonomous Skill discovery, background Worker, database replacement, and dynamic Agent publishing.
- Commit and push unless separately authorized.

## Technical notes

- Current Ask: `src/components/features/kb/ask-panel.tsx`, `src/app/api/ask`, `src/lib/ask-conversation.ts`.
- Existing requirement detail/query: `src/lib/queries/requirements.ts`; current SQLite wrapper enforces Workspace scoped reads.
- Architecture contracts: `docs/agent-development-contracts.md`, `docs/agent-platform-architecture.md`.
- OpenAI SDK primary docs: https://openai.github.io/openai-agents-js/guides/models/ and https://openai.github.io/openai-agents-js/guides/tools/.

## Arena progress

- Frame: two independent read-only candidates, same scope and rubric: Ask integration, SDK/module contracts, Workspace security, bilingual fallback, tests.
- Fan out: candidates A and B delivered separate artifacts under `/tmp/traceflow-ba-arena/`.
- Cross-judge: independent judge scored A 20/25, B 24/25.
- Pick: B is the base: explicit key, persisted selection/manifest, top-level Ask branch, atomic claim.
- Graft: A's deterministic gap flags and canonical Tool-derived citations.
- Rejected: broad search Tool, extra endpoint, generic run framework, write Tools, dynamic registration.
- Verify: isolated Ask, workflow, and source-processing checks passed; lint and typecheck passed; production build and browser picker checks passed. Live provider behavior remains unverified.

## Verification evidence

- `pnpm lint`: pass, 10 existing unused-variable warnings and no new warnings.
- `pnpm typecheck`: pass.
- `pnpm exec node scripts/verify-ask-conversation.cjs`: pass, including mocked SDK Tool Calling and local fallback.
- `pnpm exec node scripts/verify-workflow.cjs`: pass, 2079 checks; schema version 7.
- `pnpm exec node scripts/verify-source-processing.cjs`: pass.
- `pnpm build`: pass.
- `git diff --check`: pass.
- Browser: on a disposable local database with model keys empty, selected @BA, submitted REQ-003, and observed a completed saved review with 12 canonical citations. Verified picker closure and focus return.
- No live DeepSeek/OpenAI request was sent.
