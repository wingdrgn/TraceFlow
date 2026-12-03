import { z } from "zod";
import type { AgentDefinition } from "@/agent/contracts/asset";

export const businessAnalystDefinition: AgentDefinition = {
  id: "agent.business-analyst", version: 1, name: "BA Agent",
  description: "Read-only BA requirement traceability and impact scope analysis.",
  instructionsRef: "src/agent/definitions/business-analyst.md",
  inputSchema: z.object({ question: z.string().min(1).max(2000), capability: z.enum(["traceability", "impact"]) }),
  outputSchema: z.object({ answer: z.string().min(1) }), ownerModule: "requirements", requiredPermission: "ai.ask",
  allowedToolRefs: ["tool.requirements.read-traceability@1", "tool.requirements.read-impact-evidence@1"],
  allowedSkillRefs: ["skill.requirement-traceability@2", "skill.requirement-change-impact@1"], allowedAgentToolRefs: [], allowedHandoffRefs: [],
};
