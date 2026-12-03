import { baDefinition } from "@/agent/definitions/legacy-ba-v1";
import { baConfiguration } from "@/agent/configurations/legacy-ba-v1";
import { requirementTraceabilityAnalystDefinition } from "@/agent/definitions/requirement-traceability-analyst";
import { requirementTraceabilityAnalystConfiguration } from "@/agent/configurations/requirement-traceability-analyst";
import { legacyRequirementTraceabilitySkill, requirementTraceabilitySkill } from "@/agent/skills/requirement-traceability";
import { readTraceabilityToolDefinition } from "@/agent/tools/requirements/read-traceability";
import type { AgentConfiguration, AgentDefinition, AgentManifest, AssetRef, SkillDefinition } from "@/agent/contracts/asset";

function manifestRefs(definition: AgentDefinition, configuration: AgentConfiguration, skill: SkillDefinition) {
  return {
    agentRef: `${definition.id}@${definition.version}` as AssetRef,
    configurationRef: `${configuration.id}@${configuration.revision}` as AssetRef,
    toolRefs: configuration.enabledToolRefs,
    skillRefs: configuration.enabledSkillRefs,
    skillDigest: skill.contentDigest,
  };
}

export const legacyBaManifestRefs = manifestRefs(baDefinition, baConfiguration, legacyRequirementTraceabilitySkill);
export const requirementTraceabilityManifestRefs = manifestRefs(requirementTraceabilityAnalystDefinition, requirementTraceabilityAnalystConfiguration, requirementTraceabilitySkill);

export const agentMentions = {
  "requirement-traceability": requirementTraceabilityManifestRefs,
  ba: requirementTraceabilityManifestRefs,
} as const;

export const agentRegistry = [
  { kind: "agent", id: baDefinition.id, version: baDefinition.version, status: "retired", assetRef: legacyBaManifestRefs.agentRef },
  { kind: "configuration", id: baConfiguration.id, version: baConfiguration.revision, status: "retired", assetRef: legacyBaManifestRefs.configurationRef },
  { kind: "skill", id: legacyRequirementTraceabilitySkill.id, version: 1, status: "retired", assetRef: legacyBaManifestRefs.skillRefs[0], contentDigest: legacyRequirementTraceabilitySkill.contentDigest },
  { kind: "agent", id: requirementTraceabilityAnalystDefinition.id, version: 1, status: "published", assetRef: requirementTraceabilityManifestRefs.agentRef },
  { kind: "configuration", id: requirementTraceabilityAnalystConfiguration.id, version: 1, status: "published", assetRef: requirementTraceabilityManifestRefs.configurationRef },
  { kind: "skill", id: requirementTraceabilitySkill.id, version: 2, status: "published", assetRef: requirementTraceabilityManifestRefs.skillRefs[0], contentDigest: requirementTraceabilitySkill.contentDigest },
  { kind: "tool", id: readTraceabilityToolDefinition.id, version: 1, status: "published", assetRef: requirementTraceabilityManifestRefs.toolRefs[0] },
] as const;

export function resolveRequirementTraceabilityManifest(manifest: AgentManifest) {
  if (manifest.agentRef === requirementTraceabilityManifestRefs.agentRef) return { refs: requirementTraceabilityManifestRefs, definition: requirementTraceabilityAnalystDefinition, configuration: requirementTraceabilityAnalystConfiguration, skillVersion: 2 as const };
  if (manifest.agentRef === legacyBaManifestRefs.agentRef) return { refs: legacyBaManifestRefs, definition: baDefinition, configuration: baConfiguration, skillVersion: 1 as const };
  throw new Error("Unknown Agent version.");
}

export function validateRequirementTraceabilityManifest(manifest: AgentManifest) {
  const selected = resolveRequirementTraceabilityManifest(manifest);
  const { refs } = selected;
  if (manifest.configurationRef !== refs.configurationRef ||
      JSON.stringify(manifest.toolRefs) !== JSON.stringify(refs.toolRefs) ||
      JSON.stringify(manifest.skillRefs) !== JSON.stringify(refs.skillRefs) ||
      manifest.skillDigest !== refs.skillDigest) throw new Error("Agent Run manifest is invalid.");
  return selected;
}

export function validateRequirementTraceabilityRegistry(): void {
  for (const [definition, configuration, skill] of [
    [baDefinition, baConfiguration, legacyRequirementTraceabilitySkill],
    [requirementTraceabilityAnalystDefinition, requirementTraceabilityAnalystConfiguration, requirementTraceabilitySkill],
  ] as const) {
    if (configuration.agentRef !== `${definition.id}@${definition.version}`) throw new Error("Agent configuration references an unknown Agent.");
    if (!configuration.enabledToolRefs.every(ref => definition.allowedToolRefs.includes(ref))) throw new Error("Agent Tool exceeds its definition.");
    if (!configuration.enabledSkillRefs.every(ref => definition.allowedSkillRefs.includes(ref))) throw new Error("Agent Skill exceeds its definition.");
    if (!configuration.enabledSkillRefs.includes(`${skill.id}@${skill.version}`)) throw new Error("Agent Skill is not registered.");
    if (!skill.requiredToolRefs.every(ref => configuration.enabledToolRefs.includes(ref))) throw new Error("Agent Skill requires an unavailable Tool.");
  }
  if (!agentRegistry.every(entry => entry.assetRef === `${entry.id}@${entry.version}`)) throw new Error("Agent registry contains an invalid asset.");
  if (!Object.values(agentMentions).every(refs => agentRegistry.some(entry => entry.kind === "agent" && entry.status === "published" && entry.assetRef === refs.agentRef))) throw new Error("Agent mention references an unpublished Agent.");
}
