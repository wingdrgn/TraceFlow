# Workspace request and migration contract

## 1. Scope / Trigger

Apply this contract when changing authentication, Workspace selection, synchronous database wrappers, or schema migrations. Next 15 request APIs are async while the current SQLite query API is synchronous.

## 2. Signatures

- `getCurrentUser(): Promise<User | null>` awaits `cookies()` and initializes request context before querying.
- `setWorkspaceRequestContext(store: CookieReader): void` mutates the current `AsyncLocalStorage` value from an awaited cookie store.
- `currentWorkspaceId(): number` reads that value, validates the session and Workspace signature, checks membership, and returns `0` if no valid Workspace exists.
- `getDb(): DB` checks `PRAGMA user_version` before returning the HMR singleton; `openDatabase(): DB` applies schema/backfill and sets the current version after success.

## 3. Contracts

- Request context holds the session cookie and `traceflow_workspace` cookie for one async request chain. Initialize its mutable object **before the first await** in the entry point; update the same object after `await cookies()`.
- Pages and Server Actions must call `requireUser()` or `getCurrentUser()` before synchronous Workspace queries. Dashboard does this explicitly because its page query need not inherit layout context.
- The selected Workspace cookie is HMAC-bound to the session and still requires `workspace_members` authorization. Missing/invalid context returns Workspace ID `0`.
- `PRAGMA user_version` is the migration marker. Increment it when adding a new migration; mark the version only after all migrations and guards succeed.

## 4. Validation and error matrix

| Condition | Behavior |
| --- | --- |
| No or invalid session | `getCurrentUser()` returns null; Workspace ID is 0 |
| Invalid selection or no membership | First authorized Workspace is selected, or ID 0 |
| Held connection below schema version | Close it and reopen through `openDatabase()` before queries |
| Duplicate Workspace key | Redirect to dashboard `error=Workspace key already exists.`; show localized `ActionBanner` |
| Invalid Workspace key/name | Redirect with a localized validation message |

## 5. Good / base / bad cases

- Good: A signed-in member switches to an empty Workspace; dashboard and module queries return only its rows.
- Base: A member has no selection cookie; first authorized Workspace is used.
- Bad: Dev HMR retains a version 0 connection without `workspace_members`; `getDb()` reopens and migrates before the membership lookup.

## 6. Tests required

- Isolated verifier: mock `cookies()` asynchronously; assert creation, switching, duplicate-key redirect, cross-Workspace access rejection, and reopening a held connection after dropping `workspace_members` and setting version 0.
- Live Next dev browser: load dashboard, submit an existing key, verify an error banner without a 500 page, switch to SHOP, and verify seeded counts. Keep production build and mobile checks distinct if not run.

## 7. Wrong vs correct

Wrong: cast `cookies()` to a synchronous `CookieReader`, then call `.get()` inside a sync query helper. This passes `tsc` and a sync mock but triggers Next's dynamic API warning.

Correct: initialize the request-local object synchronously at the async entry point, `await cookies()`, copy its values into that object, then let synchronous query helpers read the validated request context.
