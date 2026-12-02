---
name: trellis-finish-work
description: "Check TraceFlow changes before an explicitly requested Git commit or push. Review the exact file scope, run project checks, then commit and/or push only as authorized by the user."
---

# Finish Work

Use this skill when the user asks to commit or push completed work. The request to commit authorizes a commit of the stated scope; a request to push authorizes a push to the stated remote and branch. Neither action authorizes the other. If the scope or destination is materially unclear, resolve it before that action.

## 1. Inspect the exact change

Read `PROJECT_RULES.md`, the active task if relevant, and the current Git state:

```bash
git status --short
git diff --stat
git diff --cached --stat
git branch --show-current
git remote -v
```

Identify which staged and unstaged files belong to the requested work. Review their diff. Do not include unrelated or unrecognized changes, even if they were already staged. For a push, inspect the commits that would be sent and check the destination branch.

## 2. Verify

If the requested commit or push contains code changes, run `pnpm lint` and `pnpm typecheck`. Run relevant project checks for the changed behavior. Check both staged and unstaged diffs for whitespace errors with `git diff --cached --check` and `git diff --check`, limiting path checks to the reviewed scope when unrelated work is present. If a relevant check fails, fix the issue and rerun it; report any check that cannot be run. Do not claim the Codex Stop hook or remote CI passed unless it actually ran.

## 3. Commit when requested

Stage only the reviewed files, inspect the final staged diff, and create a focused commit using the repository's message style. If an existing staged change is outside the authorized scope, keep it out of the commit without discarding the user's work. Never amend or rewrite existing commits without a separate request.

## 4. Push when requested

Confirm the remote and branch from the user's request or established repository context. Check whether the local branch is ahead, behind, or diverged before pushing. Push the reviewed commit range only to the authorized destination. Do not force push unless explicitly requested. Report the resulting commit and push outcome; remote CI and branch protection are separate checks.

Task archiving and session journaling are optional follow-up work. They do not require a clean working tree or a commit, and `.trellis/config.yaml` currently disables their automatic commits. Do not archive another task or write a journal entry merely because this skill ran.
