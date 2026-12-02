# Arena review: project modules and Agent contracts

## Frame

Artifact: complete target directory scaffold plus aligned project and Agent contract documents. Both candidates used the same PRD and repository grounding. Criteria: project boundaries, Agent asset contracts and security, SDK/infrastructure accuracy, minimal migration, and documentation consistency.

## Fan out

Two independent read-only candidates wrote `/tmp/traceflow-arena-20261202/candidate-a.md` and `candidate-b.md`. Neither edited the repository. Both recommended one Next.js Web/API application, business modules, a product Agent module, a platform module, and no runtime migration.

## Cross-judge and Pick

An independent read-only judge wrote `/tmp/traceflow-arena-20261202/judge.md`. Candidate A scored 24/25 and B 23/25. A was chosen because current regression execution and original-file storage have distinct ownership. B's narrower scaffold and explicit rule against premature Worker/database implementation were incorporated.

## Graft

The final design keeps `src/app` and `src/components`, adds `src/modules`, `src/agent`, and `src/platform`, and assigns outward AgentRun state to `agent/runtime`. Definition capabilities are an upper bound; Configuration selects a subset and cannot relax approval. Product Skills are isolated from `.agents/skills`. OpenAI SDK's Tool/Agent-as-Tool/handoff primitives are distinguished from its ordinary Agent's lack of native repository SKILL.md discovery.

Rejected shapes: immediate `apps/api`/Worker/packages split, a custom LangGraph decision graph for every new Agent, dynamic Tool upload, and treating empty directories as implemented services.

## Verify

Final repository checks: `pnpm lint` passed with 10 existing unused-variable warnings and no errors; `pnpm typecheck` passed; `git diff --check` passed; relative Markdown links in changed documents resolved; all 23 target leaf directories exist with tracked placeholder files. No SDK/model compatibility or runtime behavior was tested because packages and runtime code were not changed. The no-comments pass reported zero deletions, zero MUST KILL, and zero REVIEW findings.
