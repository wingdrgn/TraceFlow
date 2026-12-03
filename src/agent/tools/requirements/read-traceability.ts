import { tool } from "@openai/agents";
import { z } from "zod";
import { get } from "@/lib/db/client";
import { can } from "@/lib/rbac";
import { currentWorkspaceId, listWorkspaces } from "@/lib/workspace";
import type { User } from "@/lib/types";
import { readRequirementTraceability, type RequirementTraceability } from "@/modules/requirements/read-traceability";
import type { ToolDefinition } from "@/agent/contracts/asset";

export const readTraceabilityInput = z.object({ requirementKey: z.string().regex(/^REQ-[0-9]+$/i) });
export const readTraceabilityOutput = z.object({
  requirement: z.object({ key: z.string(), title: z.string(), status: z.string(), description: z.string(), url: z.string() }),
  tasks: z.array(z.object({ key: z.string(), title: z.string(), status: z.string(), url: z.string() })),
  codeModules: z.array(z.object({ key: z.string(), name: z.string(), url: z.string() })),
  testCases: z.array(z.object({ key: z.string(), title: z.string(), status: z.string(), lastResult: z.string(), url: z.string() })),
  materials: z.array(z.object({ type: z.enum(["document", "source"]), title: z.string(), summary: z.string(), content: z.string(), url: z.string() })),
  counts: z.object({ tasks: z.number(), codeModules: z.number(), testCases: z.number() }),
  gaps: z.array(z.string()),
}).nullable();

export const readTraceabilityToolDefinition = {
  id: "tool.requirements.read-traceability",
  version: 1,
  name: "read_requirement_traceability",
  description: "Read one requirement, its linked delivery records, documents, and matching processed Source text.",
  inputSchema: readTraceabilityInput,
  outputSchema: readTraceabilityOutput,
  effect: "read",
  requiredPermission: "ai.ask",
  workspaceScope: "current",
  approvalPolicyId: "none",
  timeoutMs: 10_000,
  idempotencyPolicy: "read-only",
  domainOwner: "requirements",
} as const satisfies ToolDefinition;

export interface RequirementTraceabilityToolContext {
  actorId: number;
  workspaceId: number;
  requirementKey: string;
  onRead: (result: RequirementTraceability | null) => void;
}

export function authorizedTraceabilityRead(context: RequirementTraceabilityToolContext, key: string): RequirementTraceability | null {
  const user = get<User>("SELECT * FROM users WHERE id=? AND active=1", context.actorId);
  if (!user || !can(user, readTraceabilityToolDefinition.requiredPermission)) throw new Error("Permission denied.");
  if (currentWorkspaceId() !== context.workspaceId || !listWorkspaces(user.id).some(item => item.id === context.workspaceId)) throw new Error("Workspace access denied.");
  if (key.toUpperCase() !== context.requirementKey.toUpperCase()) throw new Error("Requirement key differs from the selected Agent request.");
  const result = readRequirementTraceability(key);
  context.onRead(result);
  return result;
}

export function createReadTraceabilityTool(context: RequirementTraceabilityToolContext) {
  return tool({
    name: readTraceabilityToolDefinition.name,
    description: readTraceabilityToolDefinition.description,
    parameters: readTraceabilityInput,
    timeoutMs: readTraceabilityToolDefinition.timeoutMs,
    async execute({ requirementKey }) {
      return readTraceabilityOutput.parse(authorizedTraceabilityRead(context, requirementKey));
    },
  });
}
