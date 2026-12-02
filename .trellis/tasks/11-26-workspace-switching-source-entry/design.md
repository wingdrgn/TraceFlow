# Workspace slice design notes

## Existing boundary

`projects` currently stands in for one business project. Sidebar hardcodes SHOP, `getProject()` chooses the first row, and many read and write paths do not filter by `project_id`. A visual selector with only a cookie or UI state would expose or modify SHOP data after switching.

## Confirmed scope

The Workspace slice preceded source import; both are now tracked in this consolidated task. Every existing PM, Tech, Test, Knowledge, dashboard, and admin-facing workspace data view must switch with the active Workspace. Every read, detail lookup, mutation, aggregate, and knowledge retrieval must be scoped and checked. The selector cannot be delivered as a cosmetic switch or an empty shell.

## Initial implementation boundary

- Keep existing SHOP project and rows intact.
- Introduce workspace identity and membership, with creator management access and membership for existing seeded users in SHOP.
- Store active workspace selection per authenticated user or validated cookie, with server-side membership checks; no client-only trust.
- Render selector from authorized memberships. Creation and switching are Server Actions.
- Surface empty-state workspace home for newly created spaces.
- Complete Workspace isolation before adding source ingestion in the next phase.

## Implemented data boundary

The existing synchronous query API is used across all modules. `currentWorkspaceId()` validates the signed selection against the active session and membership. `all/get` prepend scoped CTEs for every Workspace-owned table and relation; SQLite temporary triggers reject inserts, updates, and deletes outside the active Workspace. `run` sets the trigger context immediately before each synchronous statement. This keeps legacy modules on one consistent boundary without changing every query signature. Raw SQL on `getDb()` remains limited to global account access, membership checks, and globally unique business-key allocation.

Next 15 request cookies are awaited in `getCurrentUser()` and session actions. Those async entry points initialize a mutable `AsyncLocalStorage` context before their first await and populate it from the resolved cookie store. Synchronous queries read only that request context. Creating/switching a Workspace refreshes the context after setting its cookie. An uninitialized context resolves to Workspace ID 0. `getDb()` checks `PRAGMA user_version` before reusing an HMR-held connection so schema changes cannot be skipped by a stale singleton.

## Verification risks

- A newly created workspace must not reveal SHOP rows through list pages, detail URLs, API routes, or Server Action submissions.
- Changing workspace mid-session must invalidate stale scoped page state.
- Admin users may have global account controls but workspace data must remain isolated.
- Existing database needs additive schema changes and backfill, not a reset.
