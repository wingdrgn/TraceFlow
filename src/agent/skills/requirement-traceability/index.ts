import type { SkillDefinition } from "@/agent/contracts/asset";
import { loadProductSkill } from "@/agent/skills/loader";

const instructionsRef = "src/agent/skills/requirement-traceability/SKILL.md";
const currentSkill = loadProductSkill(instructionsRef);

export function loadRequirementTraceabilitySkill(): string {
  return currentSkill.instructions;
}

export const requirementTraceabilitySkill: SkillDefinition = {
  id: "skill.requirement-traceability",
  version: 2,
  name: currentSkill.metadata.name,
  description: currentSkill.metadata.description,
  requiredToolRefs: ["tool.requirements.read-traceability@1"],
  instructionsRef,
  contentDigest: currentSkill.contentDigest,
};
