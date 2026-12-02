---
name: no-comments
description: "Spawn Comment Sicko, fix accepted findings, and offer encodings for claimed constraints."
---

# No comments

Spawn Comment Sicko. Act on accepted findings.

Defer to Comment Sicko's fresh perspective.

## Scope

Use the caller's files or diff. Otherwise use the current diff against the base branch, default `dev`, including the working tree.

## Steps

1. Spawn `Task` with `subagent_type: "comment-sicko"` where that agent is registered. Otherwise spawn a general subagent: `Agent` in Claude Code (`subagent_type: general-purpose`), `task` in OpenCode (`subagent_type: general`), or `spawn_agent` in Codex. Pass [`references/comment-sicko.md`](references/comment-sicko.md) verbatim, then the scope. Use the available default model unless the caller specifies one. If no subagent tool exists, run the prompt yourself in a fresh pass over the scope.
2. Inspect its report and diff. Reject application-code edits, scope escapes, exception-protected deletions, misstated `MUST KILL` reasons, and flags that treat kept intentional code as guilty. Reshape flags on our-code surprises stay actionable. Audit missed scoped lint and TypeScript suppressions. Correctness or safety suppressions stay actionable `MUST KILL`s. Before accepting thin `IMPORTANT` or `do not remove` kills or keeps, trace their symbol or read and apply the [`why` skill](../why/SKILL.md). Restore comments needed to explain non-obvious business constraints, complex logic, or essential custom-function usage under `AGENTS.md`. Keep an unresolved external-rule claim as `REVIEW` until checked. Revert and rerun one rejected report with the failure named. If you reject the rerun too, revert only its rejected findings, report them open, and go on with the accepted ones.
3. Fix trivial accepted flags directly by deleting a dead path, dropping a parameter, or using the real API. If any fix needs a new shape, read and apply the [`architect` skill](../architect/SKILL.md) once for the accepted set and surrounding code. Stop at the sketch. Step 4 implements.
4. Implement the smallest root-cause fix in scope. Remove every named workaround. If the root cause is out of scope, land the smallest in-scope fix and report the rest open. Read the [`principle-fix-root-causes` skill](../principle-fix-root-causes/SKILL.md) and [`principle-redesign-from-first-principles` skill](../principle-redesign-from-first-principles/SKILL.md) for guidance. Neither authorizes widening the fence nor fixing instances outside it. Never bolt on symptom guards.
5. Constraint comments say `do not remove`, `do not change wording`, or `talk to X before changing`. Leave keeps about things we cannot change. Offer the cheapest in-scope type, runtime, test, or CI lint. If approval is required, leave the constraint intact and report it open until the user approves an encoding. If approved, encode then delete.
6. Report the deletion count, restored comments, `REVIEW` keeps, reruns, architect sketch, fixes, encoding offers, encodings, unenforced constraints, and other open work.
