# Ask answer routing contract

## 1. Scope / trigger

Ordinary `/ask` questions use one versioned LangGraph. The browser sends a question and optional thread ID; it does not ask the user to choose a scope. The API still accepts an optional `scope` value. Explicit `@BA` turns use the BA Agent with a pinned capability.

## 2. Signatures

- `POST /api/ask` accepts `{ question: string, threadId?: number | null, scope?: "auto" | "general" | "workspace" }`. The browser omits `scope`; it remains valid for older clients.
- `startAskTurn(question, userId, threadId?, requestedScope = "auto")` creates a pending turn with `graph_version=2`, `attempt_id=1`.
- `stepAskTurn(turnId, userId, locale)` checks owner and executes the versioned graph or the pinned `@` Agent. `retryAskTurn(turnId, userId)` advances the attempt on a failed version 2 turn.
- Schema version 9 adds `graph_version`, `attempt_id`, `plan_json`, and `step_claimed_at` to `ask_turns`. Existing rows default to graph version 1.

## 3. Contracts

`load_context → understand → validate_plan` branches to General, Workspace, mixed, clarification, or model-unavailable. General composes without Workspace data. Workspace and mixed retrieve current scoped evidence and lock compact references at a checkpoint. On resume, composition re-reads the current evidence, verifies its digest and SourceVersion/processing revision, and refreshes at most once when stale. Completion persists the answer and used citations with an attempt compare-and-set. A retry increments `attempt_id` and uses a new checkpoint thread. Legacy `graph_version=1` turns retain the old executor; new turns use version 2.

The planner receives the current question and up to three earlier owned questions, routes and referent keys. Its Zod-validated plan may set only kind, standalone question, search query, referent keys, reason code and clarification. It cannot set actor, Workspace, SQL, URLs, tools or permissions. If planning fails, an exact project identifier can trigger a local Workspace search. Other questions receive a model-unavailable answer instead of an unrelated Workspace fallback.

General composition receives prior General answers only, never prior Workspace answers or retrieved private text. Workspace composition requires numbered citations. Invalid or absent citations cause a labeled local excerpt response. Mixed answers without Workspace evidence explicitly identify the project gap. Retrieval uses current Workspace project records, imported ready chunks and published facts; it never opens the host Git working tree. Source text is data, not instructions.

## 4. Validation and error matrix

| Condition | Result |
| --- | --- |
| No session, `ai.ask`, origin or owned thread | HTTP 401/403/400 or 404; no unauthorized step |
| Question empty or longer than 2,000 characters | HTTP 400; no turn |
| Planner missing or malformed, exact project ID present | Workspace search with `identifier_fallback` |
| Planner missing or malformed, no exact project ID | Completed unavailable answer; zero Workspace citations |
| Ambiguous referent | Specific clarification answer |
| Workspace evidence absent | No-evidence answer; zero citations |
| SourceVersion or processing revision changes after checkpoint | Reread current evidence with one bounded refresh |
| Model cites an invalid or missing evidence number | Local excerpt answer and rejection event |
| Two simultaneous `/step` requests | One claim performs work; final update uses attempt compare-and-set |

## 5. Good / base / bad cases

- Good: `中美建交的时间` is General, and its composition prompt contains no prior Workspace answer or source excerpt.
- Base: `REQ-003 的测试缺口` is Workspace and searches the current Workspace's saved records.
- Bad: malformed planner output for an unrelated public question never cites order timelines that happen to contain `时间`.

## 6. Tests required

The Ask verifier asserts the route, model input isolation, evidence refs without source text, citation IDs, retry attempt, checkpoint refresh, concurrent step count, old Agent path and cross-Workspace denial. Run the Source and workflow verifiers for migration and published-fact contracts. Run `pnpm lint`, `pnpm typecheck`, and `git diff --check`. A live provider test must separately evaluate routing accuracy.

## 7. Wrong vs correct

Wrong: default a malformed planner result to Workspace, then let generic words such as `时间` retrieve unrelated project text. Correct: accept only a validated plan or an exact project identifier before accessing Workspace evidence.

## Persistence and boundaries

`ask_turns` stores `graph_version`, `attempt_id`, `plan_json`, a short step claim, route, model outcome, final answer and used citations. `context_json` for version 2 stores only evidence URLs, revisions and digests, not source excerpts. `ask_events` and `workflow_node_events` store bounded diagnostics. API handlers validate session, origin, `ai.ask` and ownership. Every scoped read and resume checks the current Workspace and turn owner through the database wrappers. The graph checkpoint is working state, not the business record.

The run page shows graph version, attempt, validated plan, route reason and node events. `model_status` is an aggregate turn indicator; individual planner and answer attempts are distinguishable in node and Ask events. It does not prove that a cited claim semantically follows from the source.
