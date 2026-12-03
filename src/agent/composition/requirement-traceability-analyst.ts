import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Agent } from "@openai/agents";
import type { AgentManifest } from "@/agent/contracts/asset";
import { validateRequirementTraceabilityManifest, validateRequirementTraceabilityRegistry } from "@/agent/registry";
import { loadRequirementTraceabilitySkill } from "@/agent/skills/requirement-traceability";
import { createReadTraceabilityTool, type RequirementTraceabilityToolContext } from "@/agent/tools/requirements/read-traceability";

export function composeRequirementTraceabilityAnalyst(manifest: AgentManifest, context: RequirementTraceabilityToolContext, model: string): Agent {
  validateRequirementTraceabilityRegistry();
  const { definition, configuration, skillVersion } = validateRequirementTraceabilityManifest(manifest);
  const roleInstructions = skillVersion === 1 ? "" : readFileSync(join(process.cwd(), definition.instructionsRef), "utf8").trim();
  const instructions = [roleInstructions, loadRequirementTraceabilitySkill(skillVersion)].filter(Boolean).join("\n\n");
  if (instructions.length > 10_000) throw new Error("Requirement traceability instructions exceed the allowed size.");
  return new Agent({
    name: definition.name,
    model,
    instructions,
    tools: [createReadTraceabilityTool(context)],
    modelSettings: { temperature: 0.2, maxTokens: configuration.tokenBudget, parallelToolCalls: false },
  });
}
