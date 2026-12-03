import type { AgentDefinition } from "@/agent/contracts/asset";
import { z } from "zod";

export const requirementTraceabilityAnalystDefinition: AgentDefinition = {
  id: "agent.requirement-traceability-analyst",
  version: 1,
  name: "Requirement Traceability Analyst",
  description: "Read-only analysis of one requirement's delivery traceability.",
  instructionsRef: "src/agent/definitions/requirement-traceability-analyst.md",
  inputSchema: z.object({ requirementKey: z.string().regex(/^REQ-\d+$/i), question: z.string().min(1).max(2000) }),
  outputSchema: z.object({ answer: z.string().min(1) }),
  ownerModule: "requirements",
  requiredPermission: "ai.ask",
  allowedToolRefs: ["tool.requirements.read-traceability@1"],
  allowedSkillRefs: ["skill.requirement-traceability@2"],
  allowedAgentToolRefs: [],
  allowedHandoffRefs: [],
};
