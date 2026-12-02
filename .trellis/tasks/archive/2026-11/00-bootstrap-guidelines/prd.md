# Bootstrap TraceFlow Trellis workflow

## Goal

Add Trellis task capture, pre-development context, verification, and spec update workflows to TraceFlow without changing application code or committing.

## Acceptance evidence

- [x] `dev` created from `main`; pre-existing `pnpm-workspace.yaml` change preserved.
- [x] Trellis 0.5.19 initialized with Codex skills and project instructions.
- [x] Product capability baseline and engineering/frontend spec entry points written from current source.
- [x] Codex inline mode and `session_auto_commit: false` configured.
- [x] `get_context.py --mode packages` discovers product, engineering, and frontend layers.
- [x] Task CLI responds and `git diff --check` passes.

## Verification limits

No application dependencies or local database are installed in this checkout, so application type checks and lifecycle verification were not run. The generated Codex hook requires user-level Codex hook activation and may need `/hooks` approval in a compatible CLI session; AGENTS.md and skills remain usable without automatic hook injection.

## Notes

The existing `pnpm-workspace.yaml` modification predates this task and was left untouched. No commit was made.
