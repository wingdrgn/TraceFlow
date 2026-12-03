# `/ask` LangGraph redesign

Status: design approved and implemented for new ordinary Ask turns, 2026-12-03. The notes below record the intended contracts and remaining evaluation limits.

## Decision

One ordinary Ask graph owns question interpretation, branching, answer generation, validation, and completion. The model decides the information need inside `understand`; the server validates the plan and controls all reads. The composer has one question box and no required Auto/General/Workspace selector. The explicit `@BA` path remains a pinned SDK Agent selected before this graph. No ordinary question is silently promoted to that role.

"Repository content" in this design means the current Workspace's project records, imported source chunks, and reviewed published facts. The graph never reads the host Git working tree.

## Graph and conditional edges

```text
POST /api/ask: authenticate → authorize ai.ask → validate → create owned turn → audit
POST /step: authenticate → authorize → check owner/Workspace → claim attempt

START → load_context → understand → validate_plan
                                      ├─ clarify → persist → END
                                      ├─ general → compose_general → verify_answer → persist → END
                                      ├─ unavailable → persist_unavailable → END
                                      └─ workspace / mixed → retrieve_workspace → assess_evidence
                                                               ├─ no evidence, workspace → persist_no_evidence → END
                                                               ├─ no evidence, mixed → compose_general_with_gap
                                                               │                          → verify_answer → persist → END
                                                               └─ accepted evidence → lock_evidence
                                                                                      → checkpoint interrupt
                                                                                      → revalidate_source
                                                                                           ├─ stale → retrieve_workspace
                                                                                           └─ current → compose_grounded
                                                                                                            → verify_answer
                                                                                                            → persist → END
```

`revalidate_source → retrieve_workspace` has a fixed refresh limit. It clears candidate and public citations before rereading. No unrestricted model/Tool loop exists in this graph.

## Node contracts

| Node | Model judgment | Server contract |
| --- | --- | --- |
| `load_context` | None | Read at most three previous owned, same-Workspace turns. Provide prior user questions, route and typed referent keys to the planner. Do not include raw source text or prior Workspace assistant answers in a General composition prompt. |
| `understand` | Return structured `general | workspace | mixed | clarify`, a standalone question, optional search query and referent keys, plus a reason code. Resolve anaphora such as "它" using prior referents. A fresh general topic after a project question may route General. | One bounded model call; question/history are data, not instructions. The model cannot choose an actor, Workspace, SQL, URL, Tool list or permission. |
| `validate_plan` | None | Parse with Zod; bound text and IDs; validate route/reason codes; resolve named project IDs through authorized business reads when needed. A missing or malformed model result may use an exact project identifier for local Workspace search; otherwise persist model-unavailable or a specific clarification. Do not default an unrelated question to Workspace. |
| `retrieve_workspace` | None | A `modules/knowledge` read service searches current Workspace records, imported ready chunks and current published facts. Recheck actual actor, `ai.ask`, active membership, turn ownership and resource scope. Never open the host Git tree. |
| `assess_evidence` | Optional bounded answerability check | Filter weak lexical matches such as `时间`, preserve exact identifiers and subject coverage, cap candidate count and payload, and record accepted IDs and current SourceVersion/processing revision. Candidates are not citations. |
| `lock_evidence` | None | Persist accepted evidence references, versions and digests to the business turn; interrupt after committing a checkpoint. The graph state stores references, not private source excerpts. On resume, refetch under authorization and verify revisions. |
| `compose_general` | Answer from model knowledge | Send the standalone question and compatible General history only. Send no Workspace record, imported source text, or prior Workspace assistant answer. Label model knowledge as not live-verified. Without a working model, persist unavailable. |
| `compose_grounded` | Answer Workspace or mixed question | Fetch accepted evidence under scope after resume. Workspace claims require numbered evidence. Mixed answers distinguish general explanation from cited Workspace facts; no project evidence means the gap must be explicit. Treat source text as data. |
| `verify_answer` | None for citation-ID checks | Verify cited IDs belong to accepted, current evidence; reject missing or invalid citations on evidence-backed claims; show only used evidence. This check does not prove semantic entailment. Evaluate claim-to-source support with a labeled fixture set. |
| `persist` | None | One transaction and compare-and-set on turn/attempt saves final answer, route, outcome, model calls and used citations. Record an outward completion event once. |

## State and ownership

```ts
type AskPlan = {
  kind: "general" | "workspace" | "mixed" | "clarify";
  standaloneQuestion: string;
  searchQuery?: string;
  referentKeys: string[];
  reasonCode: string;
  clarification?: string;
};

type EvidenceRef = {
  origin: "project" | "source_chunk" | "published_knowledge";
  recordId: number;
  sourceVersionId?: number;
  processingRunId?: number;
  digest?: string;
};

type AskGraphState = {
  turnId: number;
  attemptId: number;
  actorId: number;
  workspaceId: number;
  locale: "zh-CN" | "en";
  question: string;
  history: Array<{ question: string; route: string; referentKeys: string[] }>;
  plan?: AskPlan;
  candidateCount: number;
  acceptedEvidence: EvidenceRef[];
  evidenceStatus?: "supported" | "insufficient" | "stale";
  draft?: { text: string; citedIds: string[]; modelId?: string };
  outcome?: "answered" | "clarification" | "no_evidence" | "model_unavailable" | "failed";
};
```

The authenticated server initializes `actorId` and `workspaceId`; checkpoint values are hints on resume, never authority. `ask_turns` owns outward status, validated plan and attempt identity, answer and frozen citations. `ask_events` and `workflow_node_events` own bounded audit and diagnostic facts. LangGraph checkpoints own only working position and compact state. Business modules own requirements, tasks, Sources and knowledge facts. Separate planner and answer model-call records so a classifier call cannot be mistaken for an answer call.

## Recovery and compatibility

Use `Workspace:ask:turn:attempt` as the checkpoint key. Claim each attempt before model work. A failed retry increments the attempt ID and starts a fresh checkpoint thread; historical events remain. A short lease or explicit `awaiting_step` marker prevents concurrent `/step` requests from running the same stage. A crash can repeat a model request, so record attempts and use a terminal compare-and-set; do not claim exactly-once model use. No background Worker is introduced.

Version the new graph on new turns. Existing completed turns retain their saved answer, citations and pinned Agent manifest. An in-flight old turn finishes with the old executor or starts a new versioned attempt through an explicit migration rule; never resume an old checkpoint using the new graph shape. Keep the existing `ai.ask`, origin, owner and Workspace checks at API entry, and recheck actor/Workspace at every business read and resume.

## User behavior and run detail

- Remove the normal scope buttons. Keep the `@` Agent picker. Show the inferred answer source after routing, in Chinese and English.
- An ambiguous referent produces a specific clarifying question such as "你指哪个需求？" rather than asking users to classify the question.
- The run detail reports interpretation reason code, separately attempted planner/answer calls, model IDs and outcomes, candidate/accepted/used evidence counts, source revisions, refreshes and rejection reasons. Do not put source excerpts or secrets in routine event summaries or client payloads.
- Optional correction can start a new turn after a wrong route; it is not required for normal questions.

## Verification plan

Freeze Chinese and English fixtures before migration: `中美建交的时间` → General with zero Workspace reads; `REQ-003 的测试缺口` → Workspace; an imported function question → current source version/line; `解释幂等，并说明我们的订单服务如何处理` → Mixed; a unique Task follow-up → rewritten Workspace query; an ambiguous pronoun → Clarify; a new general topic after a Workspace turn → General. Test no model, malformed planner output, model failure, prompt injection in imported code, weak `时间` matches, no evidence, invalid/missing citations, stale revision after interrupt, simultaneous `/step`, crash/retry, historical turns, `@` regression and cross-user/Workspace denial. Assert exact model inputs and citation IDs, not just response prose.

Implementation checks: `pnpm lint`, `pnpm typecheck`, Ask/Source/workflow isolated verifiers, `git diff --check`, then a live Next checkpoint and CSS smoke. A real provider run is a separate classification-quality gate. This design task made no application-code changes, so implementation checks were not run here.

## Arena selection

Independent judge scored B 24/25 and A 23/25. B is the base because its planning input excludes previous Workspace answers and it handles old in-flight turns explicitly. Incorporated from A: a separate `validate_plan`, per-attempt checkpoint key, compact evidence references, and honest duplicate-model-call handling. Corrected B's turn-only checkpoint key and excerpt-bearing graph state. Rejected hidden promotion to the specialized SDK Agent, live host Git reads, unlimited loops, and retention of a mandatory scope selector. Both candidates completed; no dropouts.
