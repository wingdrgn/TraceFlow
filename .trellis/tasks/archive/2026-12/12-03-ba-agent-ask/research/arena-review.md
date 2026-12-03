# Arena review: first BA Agent

## Frame
Artifact: one complete read-only requirement traceability Agent invoked manually from the existing Ask page. Rubric: Ask integration and @ UX, SDK/module contracts, Workspace authorization/audit, bilingual fallback, and verifiable tests.

## Fan out
Independent candidates A and B wrote separate designs under /tmp/traceflow-ba-arena. Both preserved normal LangGraph Ask behavior and put the BA role, configuration, Skill, Tool, registry, and SDK composition under src/agent.

## Cross-judge and Pick
The independent judge scored A 20/25 and B 24/25. B was selected for requiring an explicit requirement key, persisting the Agent selection and pinned manifest, branching at the top-level Ask step, and atomically claiming execution.

## Graft
A's deterministic traceability gap flags and canonical Tool-derived citations were incorporated. The first capability has one read-only Tool. No broad requirement search, separate Agent endpoint, write Tool, handoff, or generic Run engine was added.

## Verify
The isolated Ask verifier exercises ordinary LangGraph Ask, @BA fallback, mocked SDK Chat Completions Tool Calling, model-failure fallback, owner/Workspace isolation, and Tool authorization. The workflow and source-processing verifiers exercise the schema migration and existing paths. Lint, typecheck, build, and browser @ picker were run separately. Live provider compatibility was not exercised.
