---
name: arena
description: "Run parallel candidates for a substantial design or artifact, compare them against a concrete rubric, then synthesize and verify one result. Use when explicitly asked for Arena or when one attempt would lock in a consequential shape."
disable-model-invocation: true
---

# Arena

Use this skill within TraceFlow's Trellis workflow. Read `PROJECT_RULES.md`, `docs/agent-guardrails-workflow.md`, and the applicable `.trellis/spec/` guidance before implementation. When a task and PRD exist, they remain the contract. Do not use Arena to bypass a required user decision, project check, or the rule against commits and pushes without authorization.

Track Frame, Fan out, Cross-judge, Pick, Graft, and Verify as separate phases in the current task or progress notes.

## Frame

1. Define the artifact and give every candidate the same task, grounding files, and acceptance criteria.
2. Write a rubric with 3 to 6 criteria that can be checked against the artifact. Include relevant TraceFlow contracts, such as workspace isolation, server-side authorization, audit events, bilingual text, and module boundaries.
3. Use the Codex `spawn_agent` tool for candidates when available. Use the available default model unless the user explicitly requests a model. Choose reasoning effort only when supported and needed for the task. Keep the root agent active and stay within the session's concurrency limit. Use at least two candidates; if fewer can run, explain that Arena could not run and use Architect instead.
4. Give each candidate an isolated output location, preferably its own git worktree, otherwise a distinct temporary directory. Apply the **principle-separate-before-serializing-shared-state** skill. State file ownership and tell workers that others are editing concurrently and they must not revert those edits.

## Fan out

Launch candidates with the same prompt and separate output paths. Ask for the artifact and a short rationale naming alternatives considered. Wait for every candidate. Record any dropout and continue with the remaining candidates if at least two produced artifacts.

## Cross-judge

If a free agent slot remains, ask a separate read-only agent to score each candidate, by path, against every rubric criterion and recommend a base. If capacity or tooling prevents this, score them in the root agent and record that the independent judge was skipped. Do not require a different model vendor; Codex may expose only one provider.

## Pick

Read every artifact and rationale in full. Score each criterion before choosing. Compare with the independent judge when one ran. Resolve disagreement using the rubric and the actual artifacts. Prefer the shape a maintainer can extend while preserving TraceFlow's invariants; use the smaller API or clearer boundary as a tie-breaker.

## Graft

Review each losing candidate for specific ideas worth incorporating. Integrate them by hand into one coherent design, following **principle-redesign-from-first-principles**. If candidates converge, record the shared shape. If they diverge because the task is underspecified, refine the task contract and repeat the comparison.

## Verify

Apply **principle-prove-it-works** to the final artifact. For code, run TraceFlow's required `pnpm lint` and `pnpm typecheck`, plus checks relevant to the change. Inspect the final diff and record any unverified areas. Do not claim a candidate's checks verify the synthesized result.

## Output

Deliver one synthesized artifact and a short note identifying the chosen base, judge verdict or skip, incorporated ideas, rejected ideas, dropouts, and final verification.
