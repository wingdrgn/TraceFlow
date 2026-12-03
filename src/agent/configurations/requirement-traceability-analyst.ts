import type { AgentConfiguration } from "@/agent/contracts/asset";

export const requirementTraceabilityAnalystConfiguration: AgentConfiguration = {
  id: "agent.requirement-traceability-analyst.default",
  revision: 1,
  agentRef: "agent.requirement-traceability-analyst@1",
  modelPolicyId: "configured-compatible-chat",
  enabledToolRefs: ["tool.requirements.read-traceability@1"],
  enabledSkillRefs: ["skill.requirement-traceability@2"],
  enabledAgentToolRefs: [],
  enabledHandoffRefs: [],
  maxTurns: 4,
  maxDurationMs: 45_000,
  tokenBudget: 1200,
  approvalPolicyId: "read-only",
  sessionPolicyId: "ask-turn-only",
};
