# TraceFlow Product Agent Development Contracts

> Status: target standard for product Agents, 2026-12-03. The BA Agent implements read-only requirement traceability and impact analysis under `src/agent`; delegation and resume contracts below remain targets. See [current Agent capability chains](./agent-capability-chains.zh-CN.md) for existing LangGraph behavior. This standard applies to product Agents, not development-assistant instructions in `.agents/skills`.

## 1. Technology boundary

The target primary SDK for ordinary role Agents is the TypeScript `@openai/agents` package. The SDK owns the model-and-tool loop, Agent-as-Tool calls, handoffs, and interruption and resume primitives. TraceFlow owns role definitions, runtime configurations, shared capabilities, and business authorization. The existing `@langchain/langgraph` workflows remain in use for Source processing and the unified ordinary Ask question graph. General Ask composition calls the Chat Completions adapter inside that graph. A new role does not require its own LangGraph node sequence.

The SDK is installed and mocked compatible Chat Completions Tool Calling paths are verified for BA; the live model endpoint has not been validated. An ordinary OpenAI SDK `Agent` does not natively scan repository `SKILL.md` files. `SandboxAgent` has a separate skill capability tied to sandbox execution. The trusted composition layer parses the selected Skill's frontmatter and adds only its Markdown instructions to an ordinary Agent. This adapter is not native SDK skill discovery. If the product requires autonomous discovery of file-based skills and supporting resources, re-evaluate this choice during SDK integration. See the [Agent guide](https://openai.github.io/openai-agents-js/guides/agents/), [handoff guide](https://openai.github.io/openai-agents-js/guides/handoffs/), and [sandbox concepts](https://openai.github.io/openai-agents-js/guides/sandbox-agents/concepts/).

## 2. Assets and ownership

Every product asset has a stable, namespaced ID, such as `agent.requirement-analyst`, `skill.requirement-analysis`, or `tool.tasks.read`. Definition, Skill, and Tool `version` values and Configuration `revision` values are positive integers starting at 1. A published `kind + id + version/revision` is immutable. References pin a specific `id@version`; an existing Run must never resolve `latest` again.

Definition and Configuration filenames describe the role. Use the full kebab-case role name in both directories, for example `definitions/business-analyst.ts` and `configurations/business-analyst.ts`. The Definition ID must match the full role filename: `agent.business-analyst`. The current Configuration ID uses `configuration.<role>.default`, currently `configuration.business-analyst.default`. Role instructions use the same basename as their Definition. Only current Agent assets and current `SKILL.md` files stay in `src/agent`. `pnpm lint` checks that Agent, Configuration, Skill, and Tool IDs match their source paths, versions are positive integers, Configuration Agent refs are derived, and historical assets are absent. The Stop hook and CI both run this lint command.

| Asset and target directory | Required fields | Ownership and constraints |
| --- | --- | --- |
| `AgentDefinition` · `definitions/` | `id`, `version`, `name`, `description`, `instructionsRef`, `inputSchema`, `outputSchema`, `ownerModule`, `requiredPermission`, `allowedToolRefs`, `allowedSkillRefs`, `allowedAgentToolRefs`, `allowedHandoffRefs` | Declares the role, input/output contract, and **maximum capability set**. Reviewed instructions and allowlists contain no user data, secrets, or runtime model credentials. Permission to start the Agent does not replace permission checks on each Tool. |
| `AgentConfiguration` · `configurations/` | `id`, `revision`, `agentRef`, `modelPolicyId`, `enabledToolRefs`, `enabledSkillRefs`, `enabledAgentToolRefs`, `enabledHandoffRefs`, `maxTurns`, `maxDurationMs`, `tokenBudget`, `approvalPolicyId`, `sessionPolicyId` | Selects runtime capabilities and limits for a specific definition version. Enabled references must be subsets of the definition allowlists. Deployment or Workspace overrides may only narrow capabilities and budgets or strengthen approval requirements. Model credentials are resolved from server-side secret references. |
| `SkillDefinition` · `skills/` | `id`, `version`, `name`, `description`, `instructionsRef`, `requiredToolRefs`, `contentDigest` | Reusable **product instruction asset**. For current Agent Skills format, read `name` and `description` from `SKILL.md` frontmatter rather than maintaining duplicate literals. Required Tools are publication-time dependencies, not granted capabilities. Content comes from trusted repository or release assets, never `.agents/skills`. |
| `ToolDefinition` · `tools/` | `id`, `version`, `name`, `description`, Zod `inputSchema` and `outputSchema`, `effect`, `requiredPermission`, `workspaceScope`, `approvalPolicyId`, `timeoutMs`, `idempotencyPolicy`, `domainOwner` | Metadata and policy for one controlled call into a business module's public application service. The runtime handler `execute` is separate from this metadata and must enforce it. `effect` is `read`, `internal_write`, `external_write`, or `execute`. Writes and external effects require a stable operation key, business validation, and audit. |
| `RegistryEntry` · `registry/` | `kind`, `id`, `version`, `status`, `assetRef`, `contentDigest` | Explicit index of trusted current code assets. New Runs use only published entries. Removed versions are unavailable for execution. |

The Agent definition sets a safety ceiling; the Configuration selects within it; a Skill guides behavior; a Tool connects to an executable business capability. Do not duplicate private Tool or Skill implementations inside each role file. Skill text cannot grant permissions.

Product `SKILL.md` files follow the [Agent Skills specification](https://agentskills.io/specification): YAML frontmatter must contain `name` and `description`; `name` must match the directory name. The Markdown body holds procedure, examples, and limits without a mandatory heading template. `allowed-tools` is experimental and must not be treated as authorization. The composition layer validates the frontmatter and passes only the body as SDK instructions. Current Skill bytes and their digest are pinned in new turns.

Agent asset IDs describe bounded responsibilities. `agent.business-analyst@1` is the sole published role; it offers read-only requirement traceability and impact analysis with pinned Tool and Skill references. `@BA` selects the capability for new turns. The `@N` suffix pins a version of that stable asset ID; Configurations use an independent revision. A renamed ID begins at version 1. Removed Agent versions cannot be resumed; completed Ask answers remain readable as stored text.

An Agent management UI, Workspace enablement records, and dynamic publishing may become separate business capabilities later. The existence of `registry/` does not imply support for user-uploaded code or live Agent editing. The initial registry is an explicit map of trusted TypeScript assets. Publication checks unique IDs, pinned versions, the closure of references, valid schemas, and content digests.

## 3. Registration and composition

`composition/` follows the sequence below. It assembles assets and checks security; it is **not** a business execution graph for every Agent.

1. Load a published `AgentDefinition@version` and `AgentConfiguration@revision`. Resolve pinned versions of Skills, Tools, Agents-as-Tools, and handoff targets. Reject missing, duplicate, or unpublished references.
2. Verify that enabled capabilities stay within the definition ceiling, every Skill's required Tools are enabled, and the current actor may use each delegated Agent in the Workspace. A Configuration cannot remove approval requirements set by a definition or platform policy.
3. Add approved Skill instructions to the role instructions in a deterministic order with a size limit. Reject an oversized set or select a smaller reviewed set through configuration; never silently truncate safety instructions. This is TraceFlow's adapter for an ordinary OpenAI SDK `Agent`.
4. Wrap Tool handlers as SDK function tools. Compose child roles separately as `agent.asTool()` or `handoffs`. An Agent-as-Tool completes a subtask and returns to its parent; a handoff transfers control of the conversation. They are distinct operations.
5. Create an immutable Run manifest containing the resolved versions, policies, and digests before starting the SDK. Resume using the same manifest rather than selecting current versions.

The definition and configuration jointly limit handoff targets. A target role must separately pass its start-permission check. Bound handoff loops by `maxTurns`, budgets, deadlines, and repeated-transfer monitoring; these limits do not replace authorization. Agents-as-Tools and handoffs carry the same trusted Workspace and traceable actor and may only preserve or narrow authority. Transferring to a more privileged role must not elevate the initiating actor.

## 4. Execution context, state, and authorization

`RunContext` contains at least `runId`, `workspaceId`, `initiatingActorId` or a constrained service identity, `agentRef`, `configurationRef`, `requestKey`, `traceId`, and a deadline. The server constructs it after checking identity, membership, and the target resource. Model output, Skill text, and arbitrary client fields cannot set trusted context fields. `AgentRunManifest` pins the input resource revision and every resolved asset reference.

The application service in `agent/runtime` owns the Agent Run's **external status, events, approval links, and resume entry point**. The respective `modules/*` own Task, Source, Test, and other business records. SDK `RunState`/Session is execution and conversation state; a LangGraph checkpoint is graph working state. Neither replaces a business record. One external Run has one top-level executor. If a Graph node invokes an SDK Agent, that nested call must not create a competing external Run state.

Effective Tool authorization is the intersection of the role definition ceiling, configuration enablement, current actor permissions, Workspace and target-resource scope, and the Tool's own requirements. Validate Zod input, current authorization, budget, and approval **on every call**. Validate output and record an inspectable event after execution. Tools do not import Server Actions or raw database clients. Writes use business-module transactions and audit; retry, resume, and repeated model calls must not duplicate side effects.

An SDK approval interruption is not itself a business approval record. An approval binds the Run, Tool ID and version, exact argument digest, target resource revision, approver, and expiry. Recheck permissions and revisions on resume. Logs and Run events must not contain secrets or unbounded source text. Preserve the explicit fallback behavior of existing business paths when model access is absent or fails.

## 5. Checklist for a new Agent

1. Identify the `modules/*` owner of the relevant business facts and reuse its public query or command. Define a business interface first if none exists; do not copy SQL or state transitions into a Tool.
2. Define each new Tool's stable ID/version, schemas, permission, Workspace scope, effect, approval, and idempotency policy. Reference an existing Tool version where possible.
3. Put reusable procedural guidance under product `skills/` and declare required Tools. Confirm the Skill adds no execution authority.
4. Create an `AgentDefinition` with its identity, role, input/output contract, and capability ceiling. Create or reuse an `AgentConfiguration` to select the model, Skills, Tools, Agents-as-Tools, and handoffs.
5. Register the assets explicitly and validate reference closure, versions, capability bounds, approvals, and permissions. Test cross-Workspace denial, missing permission, duplicate writes, handoff, and resume. A Run must be traceable to pinned configuration and capability versions.

## 6. Dependency integration gate

The current `package.json` contains `@langchain/core`, `@langchain/langgraph`, `@langchain/langgraph-checkpoint-sqlite`, `zod`, `yaml`, and `@openai/agents`. BA uses SDK Tools; Agent-as-Tool, handoffs, approval/RunState, and Session remain unimplemented product features. The existing `src/lib/llm.ts` is a hand-written Chat Completions client, not an SDK model provider. Validate `OpenAIProvider({ baseURL, apiKey, useResponses: false })` with the current DeepSeek/OpenAI-compatible endpoint for Tool Calling, streaming, handoff, interruption, and resume. See [model configuration](https://openai.github.io/openai-agents-js/guides/models/).

The SDK officially supports Node.js 22+. `package.json.engines` now requires `>=22.0.0`, and local and CI Node versions satisfy it. Verify the deployment image separately. See [supported environments](https://openai.github.io/openai-agents-js/guides/troubleshooting/).
