import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { SkillDefinition } from "@/agent/contracts/asset";
import { loadProductSkill } from "@/agent/skills/loader";

const skillDirectory = "src/agent/skills/requirement-traceability";
const currentInstructionsRef = `${skillDirectory}/SKILL.md`;
const legacyInstructionsRef = `${skillDirectory}/legacy-v1.md`;
const currentSkill = loadProductSkill(currentInstructionsRef);
const legacyContent = readFileSync(join(process.cwd(), legacyInstructionsRef), "utf8");

export function loadRequirementTraceabilitySkill(version: 1 | 2 = 2): string {
  return version === 1 ? legacyContent : currentSkill.instructions;
}

export const legacyRequirementTraceabilitySkill: SkillDefinition = {
  id: "skill.requirement-traceability",
  version: 1,
  name: "Requirement traceability review",
  description: "Evidence-based read-only review of requirement delivery links.",
  requiredToolRefs: ["tool.requirements.read-traceability@1"],
  instructionsRef: legacyInstructionsRef,
  contentDigest: createHash("sha256").update(legacyContent).digest("hex"),
};

export const requirementTraceabilitySkill: SkillDefinition = {
  id: "skill.requirement-traceability",
  version: 2,
  name: currentSkill.metadata.name,
  description: currentSkill.metadata.description,
  requiredToolRefs: ["tool.requirements.read-traceability@1"],
  instructionsRef: currentInstructionsRef,
  contentDigest: currentSkill.contentDigest,
};
