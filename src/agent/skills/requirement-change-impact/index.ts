import type { SkillDefinition } from "@/agent/contracts/asset";
import { loadProductSkill } from "@/agent/skills/loader";

const instructionsRef = "src/agent/skills/requirement-change-impact/SKILL.md";
const loaded = loadProductSkill(instructionsRef);

export const requirementChangeImpactSkill: SkillDefinition = {
  id: "skill.requirement-change-impact", version: 1, name: loaded.metadata.name, description: loaded.metadata.description,
  instructionsRef, requiredToolRefs: ["tool.requirements.read-impact-evidence@1"], contentDigest: loaded.contentDigest,
};

export function loadRequirementChangeImpactSkill(): string { return loaded.instructions; }
