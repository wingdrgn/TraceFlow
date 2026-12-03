import type { Permission } from "@/lib/rbac";
import type { z } from "zod";

export type AssetRef = `${string}@${number}`;

export interface AgentDefinition {
  id: string;
  version: number;
  name: string;
  description: string;
  instructionsRef: string;
  inputSchema: z.ZodType;
  outputSchema: z.ZodType;
  ownerModule: string;
  requiredPermission: Permission;
  allowedToolRefs: readonly AssetRef[];
  allowedSkillRefs: readonly AssetRef[];
  allowedAgentToolRefs: readonly AssetRef[];
  allowedHandoffRefs: readonly AssetRef[];
}

export interface AgentConfiguration {
  id: string;
  revision: number;
  agentRef: AssetRef;
  modelPolicyId: string;
  enabledToolRefs: readonly AssetRef[];
  enabledSkillRefs: readonly AssetRef[];
  enabledAgentToolRefs: readonly AssetRef[];
  enabledHandoffRefs: readonly AssetRef[];
  maxTurns: number;
  maxDurationMs: number;
  tokenBudget: number;
  approvalPolicyId: string;
  sessionPolicyId: string;
}

export interface AgentManifest {
  agentRef: AssetRef;
  configurationRef: AssetRef;
  toolRefs: readonly AssetRef[];
  skillRefs: readonly AssetRef[];
  skillDigest: string;
  requirementKey: string;
  workspaceId: number;
  actorId: number;
}

export interface SkillDefinition {
  id: string;
  version: number;
  name: string;
  description: string;
  instructionsRef: string;
  requiredToolRefs: readonly AssetRef[];
  contentDigest: string;
}

export interface ToolDefinition {
  id: string;
  version: number;
  name: string;
  description: string;
  inputSchema: z.ZodType;
  outputSchema: z.ZodType;
  effect: "read" | "internal_write" | "external_write" | "execute";
  requiredPermission: Permission;
  workspaceScope: string;
  approvalPolicyId: string;
  timeoutMs: number;
  idempotencyPolicy: string;
  domainOwner: string;
}
