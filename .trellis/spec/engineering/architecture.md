# Engineering contracts

## Target module and Agent design

[Project module architecture](../../../docs/project-module-architecture.md) defines the complete Web/API, business, Agent, and platform boundaries. `src/modules`, `src/agent`, and `src/platform` exist as scaffolding; current runtime code has not been migrated. [Agent development contracts](../../../docs/agent-development-contracts.md) defines role/configuration/Skill/Tool/registry conventions. [Agent platform target](../../../docs/agent-platform-architecture.md) selects the OpenAI Agents SDK for future role Agents and retains LangGraph for explicit workflows; the SDK is not installed. PostgreSQL, the independent Worker, pg-boss, and object storage remain later infrastructure plans. The implementation contracts below describe the current SQLite PoC. Keep current behavior and target design distinct when changing an Agent path.

| Layer | Location | Responsibility |
| --- | --- | --- |
| Routes and UI | `src/app/`, `src/components/` | Server pages, client interactions, API routes |
| Mutations | `src/app/(app)/**/actions.ts` | Validate, authorize, transact, audit, revalidate |
| Queries | `src/lib/queries/` | Read models for pages and workflows |
| Domain rules | `src/lib/impact.ts`, `effort.ts`, `regression.ts`, `retrieval.ts`, `source-import.ts` | Analysis, scoring, search, source import and versioning |
| Persistence | `src/lib/db/` | SQLite schema, access, seed data |
| Original source files | `~/ctf/traceflowStorge` | Local immutable bytes, referenced by SQLite storage keys |
| Shared concerns | `src/lib/auth.ts`, `session.ts`, `rbac.ts`, `audit.ts`, `i18n/` | Session, roles, logging, language |

## Change checklist

- `src/lib/workspace.ts` validates the selected Workspace cookie against the session and membership. `src/lib/db/client.ts` scopes read tables through CTEs and guards writes with SQLite triggers. Read and write access to Workspace-owned tables must use the `all/get/run` wrappers; raw `getDb().prepare` is reserved for global identities and globally unique key allocation.
- The `projects` table stores Workspace identity for now; `workspace_members` stores access. Existing SHOP users are backfilled on database open. Document slugs are unique within a Workspace.
- Next 15 `cookies()` must be awaited. `getCurrentUser()` and session actions initialize a request-local `AsyncLocalStorage` value before their first await, then populate or mutate it after resolving cookies. Synchronous query helpers read this context and fail closed to Workspace ID 0 when absent. `openDatabase()` records `PRAGMA user_version = 6`; `getDb()` reopens any HMR-held connection below that version before reading Workspace-owned tables. See [Workspace runtime contract](./workspace-runtime.md).
- `sources`, `source_versions`, and `source_files` are Workspace-owned SQLite tables. A browser upload posts multipart data to `src/app/api/sources/import/route.ts` with session, permission, and origin checks. `src/lib/source-import.ts` validates paths and limits, hashes the file manifest, writes immutable originals, records parse results, then publishes the ready version. `src/app/api/sources/files/[id]/route.ts` serves originals only after a scoped row lookup. Preserve the last ready pointer on failure; reprocessing uses saved originals. The default storage root can be changed with `TRACEFLOW_STORAGE_ROOT` for isolated verification.
- `agent_runs`, `knowledge_facts`, `source_processing_runs`, `source_chunks`, `knowledge_candidates`, `agent_run_events`, and `workflow_node_events` are Workspace-owned guarded tables. `src/lib/source-chunks.ts` deterministically splits exact decoded text into at most 4,000-character pieces. The full-Source semantic path uses LangGraph `read → extract → verify` per saved chunk with a durable `agent_runs.processed_chunks` cursor. A checkpointed `await_confirmation → publish` graph interrupts for user review; only selected supported candidates become published facts. Source/version/processing revision and exact quoted line are checked before publication. `src/lib/agent/workflow-runtime.ts` stores checkpoints in `data/agent-checkpoints.db` next to the `DB_PATH` database; checkpoint IDs include Workspace and run IDs. Checkpoints are not the business record or a restart scheduler.
- Next.js must load `@langchain/langgraph-checkpoint-sqlite` as a server external package in `next.config.ts`. Its native `better-sqlite3` dependency fails when bundled by the Next development server even when isolated Node verifiers pass. Keep an HTTP/browser checkpoint smoke check in verification after changing this boundary.
- `ask_threads`, `ask_turns`, and `ask_events` are Workspace-owned guarded tables. `src/lib/ask-conversation.ts` requires scoped table access and matching thread owner. LangGraph `retrieve → validate_evidence → compose → persist` uses a checkpoint interrupt after validation, preserving `pending → composing → completed/failed` across requests. Retrieval searches current ready SourceVersion's chunks, reviewed/published facts matching its processing revision, and legacy project records. Bounded evidence and fixed citations are saved before model composition. API mutations check session, `ai.ask`, and origin. The model gets numbered evidence and short prior-turn context; no question reparses originals. Missing/failed model access gives a labeled local response. The run detail page shows actual persisted node inputs and outputs, not hidden reasoning. There is no background worker or token stream.

- Trace the affected path from page/form to action, query, domain rule, and table before editing.
- For schema changes, update schema, types, seeds, reads, and writes together. Document handling of existing databases; `CREATE TABLE IF NOT EXISTS` is not a migration system.
- Use transactions for multi-step writes. Enforce permissions on the server even if UI controls are hidden.
- Preserve audit evidence and state-transition guards for workflow changes.
- Keep local rule and search fallbacks usable without model credentials.
