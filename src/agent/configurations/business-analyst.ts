import { assetRef, type AgentConfiguration } from "@/agent/contracts/asset";
import { businessAnalystDefinition } from "@/agent/definitions/business-analyst";

export const businessAnalystConfiguration: AgentConfiguration = {
  id: "configuration.business-analyst.default", revision: 1,
  agentRef: assetRef(businessAnalystDefinition.id, businessAnalystDefinition.version), modelPolicyId: "configured-compatible-chat",
  enabledToolRefs: ["tool.requirements.read-traceability@1", "tool.requirements.read-impact-evidence@1"],
  enabledSkillRefs: ["skill.requirement-traceability@2", "skill.requirement-change-impact@1"],
  enabledAgentToolRefs: [], enabledHandoffRefs: [], maxTurns: 4, maxDurationMs: 45_000, tokenBudget: 1500,
  approvalPolicyId: "read-only", sessionPolicyId: "ask-turn-only",
};
