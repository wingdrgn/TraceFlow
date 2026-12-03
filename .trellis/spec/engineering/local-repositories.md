# Local repository source contract

## 1. Scope / trigger

This contract applies when changing the existing Local folder choice, linked Git repository records, file preview, or BA repository evidence. Browser folder uploads and local repository links are different storage modes under the same product entry.

## 2. Signatures

- `GET /api/sources/local-folders?path=<absolute-directory>` lists directories within `TRACEFLOW_LOCAL_SOURCE_ROOTS`.
- `POST /api/sources/local-folders` accepts `{ action: "choose" | "inspect" | "import", directory?, name?, expectedIsGit?, expectedPath?, expectedHeadCommit? }`.
- `inspectLocalDirectory(path)` returns `{ path, name, isGit, branch, headCommit, dirty, checkedAt }`.
- `readRepositoryFile(sourceId, relativePath)` returns current text, SHA-256, Git state, and read time.
- `local_repository_links` owns the Workspace-scoped absolute path and last detected branch/HEAD. The linked `sources` row remains `kind='folder'` and has no `source_versions` row.

## 3. Contracts

`TRACEFLOW_LOCAL_SOURCE_ROOTS` is a path-delimited list of allowed roots. If unset, the parent of `process.cwd()` is used for the local PoC. The same Local folder UI choice opens the macOS folder chooser on the Next.js host, then resolves and inspects the selected path on the server; no Git-specific top-level choice exists. Canceling selection has no effect. A Git root is linked in place without copying files or indexing the whole tree. An ordinary folder uses the existing snapshot import service.

The browser `webkitdirectory` control exposes relative paths, not the host directory path. The macOS chooser supplies the server-side path needed for an in-place repository link. It requires an interactive macOS login session on the Next.js host. BA impact evidence reads a bounded set of tracked text files in the current working tree. It records a hash and a citation URL with `sha256`; the source page hides changed content when this hash no longer matches. Repository evidence reaches a configured model only when `TRACEFLOW_ALLOW_REPOSITORY_MODEL_CONTEXT=1`; otherwise the BA report uses local evidence.

## 4. Validation & error matrix

| Condition | Result |
| --- | --- |
| User lacks `doc.write` or active Workspace | Local-folder API rejects the request. |
| Path escapes allowed roots or cannot be resolved | Inspection and import reject it. |
| Directory is inside a Git worktree but is not its root | Inspection rejects it, preventing accidental ordinary-folder upload. |
| `.git` marker is invalid or Git detection fails | Inspection rejects it; no fallback copy occurs. |
| Folder changes between inspect and import | Expected path, Git state, and HEAD mismatch reject import. |
| Repository file is not tracked, is a symlink, exceeds 2 MB, or escapes root | Preview and Agent read reject it. |
| Citation hash differs from current file | Detail page shows a changed-source warning instead of current text. |

## 5. Good / base / bad cases

- Good: Selecting a Git root links it, shows the branch in `/docs/sources`, and BA cites a tracked file line without creating original-file storage.
- Base: Selecting a plain folder uses the existing immutable source import.
- Bad: Selecting a nested Git subdirectory must fail inspection instead of uploading an unexpected project snapshot.

## 6. Tests required

Run `node scripts/verify-local-repositories.cjs`. It creates a disposable repository and database, confirms detection, no-copy storage, BA report citation, changed-file hash, path rejection, and Workspace isolation. Also run `pnpm lint`, `pnpm typecheck`, `node scripts/verify-source-import.cjs`, and `node scripts/verify-ask-conversation.cjs`. After page changes, check the development CSS response and inspect both locales on desktop and narrow screens.

## 7. Wrong vs correct

Wrong: infer a server path from `webkitRelativePath`, copy an entire Git folder, and label that upload as a live repository.

Correct: use a server-resolved path from the existing Local folder choice, detect Git at the worktree root, save a Workspace-scoped link, and read bounded files from the original path when requested.
