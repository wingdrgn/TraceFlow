import type { AgentDefinition } from "@/agent/contracts/asset";
import { z } from "zod";

export const baDefinition: AgentDefinition = {
  id: "agent.ba",
  version: 1,
  name: "BA",
  description: "Read-only business analysis of one requirement's delivery traceability.",
  instructionsRef: "skill.requirement-traceability@1",
  inputSchema: z.object({ requirementKey: z.string().regex(/^REQ-\d+$/i), question: z.string().min(1).max(2000) }),
  outputSchema: z.object({ answer: z.string().min(1) }),
  ownerModule: "requirements",
  requiredPermission: "ai.ask",
  allowedToolRefs: ["tool.requirements.read-traceability@1"],
  allowedSkillRefs: ["skill.requirement-traceability@1"],
  allowedAgentToolRefs: [],
  allowedHandoffRefs: [],
};
