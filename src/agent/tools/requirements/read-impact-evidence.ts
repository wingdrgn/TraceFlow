import { tool } from "@openai/agents";
import { z } from "zod";
import { get } from "@/lib/db/client";
import { can } from "@/lib/rbac";
import { currentWorkspaceId, listWorkspaces } from "@/lib/workspace";
import type { User } from "@/lib/types";
import type { ToolDefinition } from "@/agent/contracts/asset";
import { readRequirementImpactEvidence, type ImpactEvidenceBundle } from "@/modules/requirements/impact-analysis";
import { getLocalRepository } from "@/lib/local-repositories";

const inputSchema = z.object({ requirementKey: z.string().regex(/^REQ-[0-9]+$/i) });
const evidenceSchema = z.object({ id: z.string(), kind: z.enum(["requirement", "task", "code", "test", "document", "neighbor", "source", "repository"]),
  recordId: z.number(), title: z.string(), url: z.string(), summary: z.string(), content: z.string(), revision: z.string(),
  relation: z.enum(["baseline", "direct", "shared_module", "shared_test", "text_match"]), path: z.array(z.string()) });
const outputSchema = z.object({ requirement: z.object({ id: z.number(), key: z.string(), title: z.string(), description: z.string(), version: z.number(), updatedAt: z.string(), url: z.string() }),
  change: z.object({ id: z.number(), key: z.string(), title: z.string(), url: z.string() }).nullable(), proposal: z.string(),
  evidence: z.array(evidenceSchema), gaps: z.array(z.string()), truncated: z.boolean(), digest: z.string() }).nullable();

export const readImpactEvidenceToolDefinition = {
  id: "tool.requirements.read-impact-evidence", version: 1, name: "read_requirement_impact_evidence",
  description: "Read bounded requirement impact evidence for the selected Workspace and analysis target.",
  inputSchema, outputSchema, effect: "read", requiredPermission: "ai.ask", workspaceScope: "current", approvalPolicyId: "none",
  timeoutMs: 10_000, idempotencyPolicy: "read-only", domainOwner: "requirements",
} as const satisfies ToolDefinition;

export interface ImpactToolContext {
  actorId: number;
  workspaceId: number;
  requirementKey: string;
  changeKey?: string;
  proposal: string;
  onRead: (result: ImpactEvidenceBundle | null) => void;
  repositoryEvidence?: ImpactEvidenceBundle["evidence"];
}

export function authorizedImpactRead(context: ImpactToolContext, key: string): ImpactEvidenceBundle | null {
  const user = get<User>("SELECT * FROM users WHERE id=? AND active=1", context.actorId);
  if (!user || !can(user, readImpactEvidenceToolDefinition.requiredPermission)) throw new Error("Permission denied.");
  if (currentWorkspaceId() !== context.workspaceId || !listWorkspaces(user.id).some(item => item.id === context.workspaceId)) throw new Error("Workspace access denied.");
  if (key.toUpperCase() !== context.requirementKey.toUpperCase()) throw new Error("Requirement key differs from the selected BA request.");
  const result = readRequirementImpactEvidence({ requirementKey: key, changeKey: context.changeKey, proposal: context.proposal });
  if (result && context.repositoryEvidence?.length) {
    for (const item of context.repositoryEvidence) if (!getLocalRepository(item.recordId)) throw new Error("Repository access denied.");
    result.evidence.push(...context.repositoryEvidence);
  }
  context.onRead(result);
  return result;
}

export function createReadImpactEvidenceTool(context: ImpactToolContext) {
  return tool({ name: readImpactEvidenceToolDefinition.name, description: readImpactEvidenceToolDefinition.description,
    parameters: inputSchema, timeoutMs: readImpactEvidenceToolDefinition.timeoutMs,
    async execute({ requirementKey }) { return outputSchema.parse(authorizedImpactRead(context, requirementKey)); } });
}
