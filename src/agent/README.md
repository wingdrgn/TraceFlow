# Product Agent module

This is target directory scaffolding. Existing LangGraph code remains under `src/lib/agent` and `src/lib/ask-conversation.ts`.

`definitions` declare role identity and maximum capabilities; `configurations` select versions and runtime options. Shared `skills` and `tools` are registered explicitly. `composition` resolves them into SDK Agents; `runtime` owns outward Agent Run state; `workflows` is reserved for explicit LangGraph flows. Product Skills are separate from repository development-assistant instructions under `.agents/skills`. See [the Agent contract](../../docs/agent-development-contracts.md).
