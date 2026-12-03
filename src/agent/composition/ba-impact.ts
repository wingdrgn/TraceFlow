import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Agent } from "@openai/agents";
import type { AgentManifest } from "@/agent/contracts/asset";
import { baManifestRefs, validateBaManifest, validateBaRegistry } from "@/agent/registry";
import { loadRequirementChangeImpactSkill } from "@/agent/skills/requirement-change-impact";
import { createReadImpactEvidenceTool, type ImpactToolContext } from "@/agent/tools/requirements/read-impact-evidence";

export function composeBaImpactAgent(manifest: AgentManifest, context: ImpactToolContext, model: string): Agent {
  validateBaRegistry();
  const { definition, configuration } = validateBaManifest(manifest);
  if (manifest.agentRef !== baManifestRefs.agentRef || manifest.capability !== "impact") throw new Error("Invalid BA impact capability.");
  const instructions = [readFileSync(join(process.cwd(), definition.instructionsRef), "utf8").trim(), loadRequirementChangeImpactSkill()].join("\n\n");
  if (instructions.length > 10_000) throw new Error("BA instructions exceed the allowed size.");
  return new Agent({ name: definition.name, model, instructions, tools: [createReadImpactEvidenceTool(context)],
    modelSettings: { temperature: 0.2, maxTokens: configuration.tokenBudget, parallelToolCalls: false } });
}
