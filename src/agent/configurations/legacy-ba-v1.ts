import type { AgentConfiguration } from "@/agent/contracts/asset";

export const baConfiguration: AgentConfiguration = {
  id: "agent.ba.default",
  revision: 1,
  agentRef: "agent.ba@1",
  modelPolicyId: "configured-compatible-chat",
  enabledToolRefs: ["tool.requirements.read-traceability@1"],
  enabledSkillRefs: ["skill.requirement-traceability@1"],
  enabledAgentToolRefs: [],
  enabledHandoffRefs: [],
  maxTurns: 4,
  maxDurationMs: 45_000,
  tokenBudget: 1200,
  approvalPolicyId: "read-only",
  sessionPolicyId: "ask-turn-only",
};
