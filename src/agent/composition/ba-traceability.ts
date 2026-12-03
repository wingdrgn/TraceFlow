import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Agent } from "@openai/agents";
import type { AgentManifest } from "@/agent/contracts/asset";
import { validateBaManifest, validateBaRegistry } from "@/agent/registry";
import { loadRequirementTraceabilitySkill } from "@/agent/skills/requirement-traceability";
import { createReadTraceabilityTool, type RequirementTraceabilityToolContext } from "@/agent/tools/requirements/read-traceability";

export function composeBaTraceabilityAgent(manifest: AgentManifest, context: RequirementTraceabilityToolContext, model: string): Agent {
  validateBaRegistry();
  const { definition, configuration } = validateBaManifest(manifest);
  if (manifest.capability !== "traceability") throw new Error("Invalid BA traceability capability.");
  const roleInstructions = readFileSync(join(process.cwd(), definition.instructionsRef), "utf8").trim();
  const instructions = [roleInstructions, loadRequirementTraceabilitySkill()].join("\n\n");
  if (instructions.length > 10_000) throw new Error("Requirement traceability instructions exceed the allowed size.");
  return new Agent({
    name: definition.name,
    model,
    instructions,
    tools: [createReadTraceabilityTool(context)],
    modelSettings: { temperature: 0.2, maxTokens: configuration.tokenBudget, parallelToolCalls: false },
  });
}
