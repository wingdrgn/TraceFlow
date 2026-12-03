# Current product capability baseline

TraceFlow is a development lifecycle traceability PoC with multiple Workspaces. Nebula Commerce (SHOP) is seeded demonstration data in one Workspace.

## Workspaces

- Active users can create a Workspace with a unique key and name. The creator becomes its manager.
- Existing seeded users belong to SHOP. A user's selector lists only Workspaces with active membership.
- The selected Workspace scopes requirements, tasks, code modules, changes, test cases, regression plans, documents, dashboard metrics, local knowledge search, and workspace audit events. Direct detail IDs and write actions cannot cross the boundary.
- New Workspaces start empty but support the existing modules and local source import immediately. Member management remains future work.

## Requirements and delivery

- PM manages requirements and tasks; tasks include status and effort information.
- Requirements link to code modules and test cases through explicit database relations.
- Dashboard and detail pages show connected delivery and traceability data.

## Change lifecycle

- Change requests progress through draft, analysis, pending approval, approval or rejection, and implementation.
- Approval submission requires stored impact analysis and an effort estimate. PM/Admin approval records final effort.
- Impact analysis uses requirement-to-module links and explainable rules based on module layer, risk, size, and change type. It does not inspect Git diffs.
- Test-change suggestions derive from affected modules and requirement coverage; unresolved suggestions block implementation.
- Marking an approved change implemented requires the latest non-aborted linked regression plan to be completed, all required cases to pass, and no failed, blocked, or unexecuted case. Plan completion alone does not grant release eligibility.

## Testing and knowledge

- Test cases link to requirements and modules. Regression recommendations score requirement links, affected module coverage, risk, and historical result.
- Required recommended cases are included by the server and cannot be removed or skipped. Execution freezes plan membership; retests append history while summaries use the latest result.
- Markdown documents can be searched, edited with version checks, linked to requirements/modules, and exported individually.
- The `/docs/sources` view imports one local file or a selected folder as a Source. Each changed import creates an immutable file snapshot; identical current snapshots do not create a version. Users can inspect relative paths, supported UTF-8 text with line anchors, original downloads, and version history. Failed versions retain the last ready version and can be reprocessed when originals were saved.
- Imported Sources have a separate local search view. The `/ask` conversation retrieves current saved text chunks, user-published facts and project records; document links, embeddings and a knowledge graph remain future work.
- Every successful SourceVersion now has a separate published text-processing run. All supported text/code files are stored as bounded, version/file/line-addressable SQLite chunks; unsupported formats remain original-only. Existing parsed versions are backfilled on database open. Source detail shows processing coverage independently of original-file availability.
- A user explicitly starts whole-Source semantic knowledge construction from the current version. LangGraph processes each saved chunk through read, extraction and exact-line verification nodes; candidates wait for user selection. A separate checkpointed LangGraph human-interrupt/publish step writes only approved facts. Failed model steps resume without re-uploading or re-parsing. The run is driven by the open page rather than a background worker. Candidates and superseded facts are excluded from formal answer retrieval.
- `/ask` is a persistent per-user, per-Workspace conversation orchestrated by LangGraph retrieve, validate, compose and persist nodes. Each turn records real node inputs/results, saved evidence and citations. Retrieval uses current source chunks, reviewed and published semantic facts and existing project records; composition uses the configured compatible model or a labeled local evidence fallback. Source and ask run detail pages expose actual node outputs and rejection reasons. The page has a full-height chat layout with no outer content padding; long conversations scroll inside the message pane while the composer stays visible.
- A user can explicitly invoke the read-only Requirement Traceability Analyst from `/ask` with `@requirement-traceability` and a requirement key; `@BA` remains a compatibility alias. It reviews requirement-to-Task, code-module, and test-case links through a Workspace-scoped Tool, reports deterministic gaps, and cites the actual project records. OpenAI Agents SDK runs this turn when a model is configured; a labeled local review remains available without one. Normal questions continue through LangGraph.
- Knowledge Q&A searches local records and cites sources. A configured compatible LLM can compose answers; missing or failed model access falls back to local excerpts.

## Access and audit

- Admin, PM, Tech, and Test have role-based permissions. Server actions enforce write permissions and log important changes.
- Authentication uses a signed HTTP-only session cookie and active-user validation.
- The UI supports Simplified Chinese and English; stored project records are not translated.

## Current scope limits

The PoC uses a local SQLite business database with multiple Workspace projects and a separate SQLite graph checkpoint file. Source import runs on the same machine as Next.js and stores originals under `~/ctf/traceflowStorge`. Semantic knowledge building needs a configured compatible model endpoint; without one it cannot run. Formal Q&A has a labeled local evidence fallback. Git/PR analysis, CI test-result import, vector search, PDF/DOCX extraction, background Q&A execution, automatic run restart, and cross-workspace sharing are not implemented.
