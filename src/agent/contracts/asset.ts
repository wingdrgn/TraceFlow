import type { Permission } from "@/lib/rbac";
import type { z } from "zod";

export type AgentAssetId = `agent.${string}`;
export type ConfigurationAssetId = `configuration.${string}`;
export type SkillAssetId = `skill.${string}`;
export type ToolAssetId = `tool.${string}`;
export type AssetId = AgentAssetId | ConfigurationAssetId | SkillAssetId | ToolAssetId;
export type AssetRef = `${AssetId}@${number}`;

export function assetRef(id: AssetId, version: number): AssetRef {
  return `${id}@${version}`;
}

export interface AgentDefinition {
  id: AgentAssetId;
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
  id: ConfigurationAssetId;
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
  capability: "traceability" | "impact";
  changeKey?: string;
  proposal?: string;
}

export interface SkillDefinition {
  id: SkillAssetId;
  version: number;
  name: string;
  description: string;
  instructionsRef: string;
  requiredToolRefs: readonly AssetRef[];
  contentDigest: string;
}

export interface ToolDefinition {
  id: ToolAssetId;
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
