import { createHash } from "node:crypto";
import { businessAnalystDefinition } from "@/agent/definitions/business-analyst";
import { businessAnalystConfiguration } from "@/agent/configurations/business-analyst";
import { requirementTraceabilitySkill } from "@/agent/skills/requirement-traceability";
import { requirementChangeImpactSkill } from "@/agent/skills/requirement-change-impact";
import { readTraceabilityToolDefinition } from "@/agent/tools/requirements/read-traceability";
import { readImpactEvidenceToolDefinition } from "@/agent/tools/requirements/read-impact-evidence";
import { assetRef, type AgentManifest } from "@/agent/contracts/asset";

export const baManifestRefs = {
  agentRef: assetRef(businessAnalystDefinition.id, businessAnalystDefinition.version),
  configurationRef: assetRef(businessAnalystConfiguration.id, businessAnalystConfiguration.revision),
  toolRefs: businessAnalystConfiguration.enabledToolRefs,
  skillRefs: businessAnalystConfiguration.enabledSkillRefs,
  skillDigest: createHash("sha256").update(`${requirementTraceabilitySkill.contentDigest}:${requirementChangeImpactSkill.contentDigest}`).digest("hex"),
};

export const agentMentions = { ba: baManifestRefs } as const;

export const agentRegistry = [
  { kind: "agent", id: businessAnalystDefinition.id, version: businessAnalystDefinition.version, status: "published", assetRef: baManifestRefs.agentRef },
  { kind: "configuration", id: businessAnalystConfiguration.id, version: businessAnalystConfiguration.revision, status: "published", assetRef: baManifestRefs.configurationRef },
  { kind: "skill", id: requirementTraceabilitySkill.id, version: requirementTraceabilitySkill.version, status: "published", assetRef: assetRef(requirementTraceabilitySkill.id, requirementTraceabilitySkill.version), contentDigest: requirementTraceabilitySkill.contentDigest },
  { kind: "skill", id: requirementChangeImpactSkill.id, version: requirementChangeImpactSkill.version, status: "published", assetRef: assetRef(requirementChangeImpactSkill.id, requirementChangeImpactSkill.version), contentDigest: requirementChangeImpactSkill.contentDigest },
  { kind: "tool", id: readTraceabilityToolDefinition.id, version: readTraceabilityToolDefinition.version, status: "published", assetRef: assetRef(readTraceabilityToolDefinition.id, readTraceabilityToolDefinition.version) },
  { kind: "tool", id: readImpactEvidenceToolDefinition.id, version: readImpactEvidenceToolDefinition.version, status: "published", assetRef: assetRef(readImpactEvidenceToolDefinition.id, readImpactEvidenceToolDefinition.version) },
] as const;

export function validateBaManifest(manifest: AgentManifest) {
  if (manifest.agentRef !== baManifestRefs.agentRef || manifest.configurationRef !== baManifestRefs.configurationRef ||
      JSON.stringify(manifest.toolRefs) !== JSON.stringify(baManifestRefs.toolRefs) ||
      JSON.stringify(manifest.skillRefs) !== JSON.stringify(baManifestRefs.skillRefs) ||
      manifest.skillDigest !== baManifestRefs.skillDigest ||
      (manifest.capability !== "traceability" && manifest.capability !== "impact")) throw new Error("BA Agent version or capability is unavailable.");
  return { definition: businessAnalystDefinition, configuration: businessAnalystConfiguration };
}

export function validateBaRegistry(): void {
  const definition = businessAnalystDefinition;
  const configuration = businessAnalystConfiguration;
  if (configuration.agentRef !== baManifestRefs.agentRef) throw new Error("Agent configuration references an unknown Agent.");
  if (!configuration.enabledToolRefs.every(ref => definition.allowedToolRefs.includes(ref))) throw new Error("Agent Tool exceeds its definition.");
  if (!configuration.enabledSkillRefs.every(ref => definition.allowedSkillRefs.includes(ref))) throw new Error("Agent Skill exceeds its definition.");
  for (const skill of [requirementTraceabilitySkill, requirementChangeImpactSkill]) {
    if (!configuration.enabledSkillRefs.includes(`${skill.id}@${skill.version}`)) throw new Error("Agent Skill is not registered.");
    if (!skill.requiredToolRefs.every(ref => configuration.enabledToolRefs.includes(ref))) throw new Error("Agent Skill requires an unavailable Tool.");
  }
  if (!agentRegistry.every(entry => entry.assetRef === `${entry.id}@${entry.version}`)) throw new Error("Agent registry contains an invalid asset.");
}
