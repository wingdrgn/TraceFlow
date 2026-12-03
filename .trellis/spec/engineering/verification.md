# Verification contract

| Check | Command | Scope |
| --- | --- | --- |
| Type safety | `pnpm typecheck` | Regenerate Next route types, then compile TypeScript without output |
| Agent asset identities | `pnpm lint` and `node scripts/verify-agent-assets.mjs` | Semantic IDs match role, Skill, and Tool paths; positive versions, derived refs, and no historical Agent assets |
| Isolated lifecycle | `pnpm exec node scripts/verify-workflow.cjs` | Seeded disposable SQLite database, handlers, queries, server rendering |
| Source import | `pnpm exec node scripts/verify-source-import.cjs` | Disposable source storage, versions and Workspace isolation |
| Source processing | `pnpm exec node scripts/verify-source-processing.cjs` | All-file chunks, LangGraph nodes, candidate review/publish, formal ask consumption, backfill and Workspace isolation |
| Q&A conversation | `pnpm exec node scripts/verify-ask-conversation.cjs` | Saved-source retrieval, staged turn, BA SDK mock Tool Calling and local fallback, fixed citations, follow-up, owner and Workspace isolation |
| HTTP smoke | `pnpm exec node scripts/smoke.mjs` | Requires an already running application |
| Dev stylesheet | `node scripts/check-dev-css.mjs` | Requires an already running application; fetches `/login`, follows its actual stylesheet URL and requires HTTP 200, `text/css`, nonempty CSS |

The isolated verifier does not prove browser interaction, live LLM behavior, or a production build. Claim those only when separately verified.
For a live whole-Source smoke test, run `node --env-file=.env.local scripts/verify-source-processing-live.cjs`. It sends three synthetic files to the configured endpoint, uses disposable storage, publishes supported candidates through the approval graph and leaves project sources untouched.

### Common mistake: two development servers share `.next`

Before starting `pnpm dev`, check whether this repository already has a running Next server and reuse it. Two processes can serve HTML and static files from different build states while writing the same `.next` directory. A page may render without any styling even though its HTML returns 200. For browser UI verification, run `node scripts/check-dev-css.mjs` against that running server and inspect the rendered page in the user's browser. A styled in-app browser screenshot from an earlier point in time is not evidence that the user's Chrome tab currently loads CSS. If the CSS returns 404, stop all development processes for this repository, clear only the generated `.next` directory, and start one server. After restart, rerun the script and reload the user's tab; require both a served CSS 200 and visibly applied styling.

Workspace changes should verify a new empty Workspace, CRUD in that Workspace, direct ID access to SHOP data, cross-workspace trace links, non-member selection, and switching back. Test additive migrations using a disposable copy of an existing database.
Mock `cookies()` as an async function. Test a held SQLite connection below the current schema version and duplicate Workspace creation. For Next request-context or migration changes, exercise the already running dev app in a browser: load dashboard, submit a duplicate key, switch between an empty Workspace and SHOP, and inspect visible errors. Typecheck and the isolated verifier cannot replace this check.

## Per-task check

1. Map acceptance criteria to code and observable checks.
2. Run the smallest relevant checks; use the isolated verifier for cross-layer workflow or data-relation changes.
3. Record commands, outcomes, and unverified surfaces in the task PRD.
4. Check `git diff --check` and review changed files before reporting completion. Do not stage or commit without authorization.
