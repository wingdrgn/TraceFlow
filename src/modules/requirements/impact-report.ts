import { z } from "zod";
import { get, run } from "@/lib/db/client";
import { logAudit } from "@/lib/audit";
import { can } from "@/lib/rbac";
import { currentWorkspaceId } from "@/lib/workspace";
import type { User } from "@/lib/types";
import type { Locale } from "@/lib/i18n";
import type { AgentManifest } from "@/agent/contracts/asset";
import type { ImpactEvidenceBundle, ImpactEvidenceKind } from "@/modules/requirements/impact-analysis";

const modelOutputSchema = z.object({
  changeItems: z.array(z.object({ text: z.string().min(3).max(300) })).max(8),
  hypotheses: z.array(z.object({ changeItemId: z.string().regex(/^C[1-8]$/), evidenceIds: z.array(z.string().regex(/^E\d+$/)).min(1).max(4),
    claim: z.string().min(5).max(350), verificationAction: z.string().min(5).max(250) })).max(8),
});

export type ModelImpactOutput = z.infer<typeof modelOutputSchema>;
export function parseModelImpactOutput(value: unknown, bundle: ImpactEvidenceBundle): ModelImpactOutput | null {
  const parsed = modelOutputSchema.safeParse(value);
  if (!parsed.success) return null;
  const analysisText = bundle.proposal || `${bundle.requirement.title}\n${bundle.requirement.description}`;
  const changeItems = parsed.data.changeItems.filter(item => analysisText.includes(item.text));
  if (!changeItems.length || changeItems.length !== parsed.data.changeItems.length) return null;
  const validEvidence = new Set(bundle.evidence.map(item => item.id));
  const hypotheses = parsed.data.hypotheses.filter(item => Number(item.changeItemId.slice(1)) <= changeItems.length && item.evidenceIds.every(id => validEvidence.has(id)));
  if (hypotheses.length !== parsed.data.hypotheses.length) return null;
  return { changeItems, hypotheses };
}

export interface ImpactFinding {
  id: string;
  changeItemIds: string[];
  dimension: "business" | "requirement" | "delivery" | "technical" | "test" | "knowledge" | "operation";
  targetRef: { kind: ImpactEvidenceKind; id: number; url: string } | null;
  claim: string;
  mechanism: string;
  path: string[];
  relation: "explicit" | "shared" | "text_lead" | "hypothesis";
  evidenceClass: "direct_link" | "indirect_candidate" | "unverified";
  evidenceIds: string[];
  businessSeverity: null;
  reviewPriority: "medium";
  assumptions: string[];
  verificationAction: string;
  suggestedRole: "BA" | "PM" | "Tech" | "Test";
}

export interface ImpactReport {
  revision: number;
  requirement: ImpactEvidenceBundle["requirement"];
  change: ImpactEvidenceBundle["change"];
  proposal: string;
  changeItems: Array<{ id: string; text: string }>;
  status: "limited" | "ready_for_review" | "stale";
  modelStatus: "not_called" | "succeeded" | "failed";
  reviewStatus: "pending";
  findings: ImpactFinding[];
  gaps: string[];
  coverage: { evidenceCount: number; truncated: boolean; sources: string[]; searchedSources: boolean; excluded: string[]; unverifiedDimensions: ImpactFinding["dimension"][] };
  evidence: Array<Omit<ImpactEvidenceBundle["evidence"][number], "content">>;
  evidenceDigest: string;
  agentRef: string;
  assetRefs: { configurationRef: string; toolRefs: string[]; skillRefs: string[]; skillDigest: string };
  model: string | null;
  generatedAt: string;
}

function dimension(kind: ImpactEvidenceKind): ImpactFinding["dimension"] {
  return kind === "task" ? "delivery" : kind === "code" || kind === "repository" ? "technical" : kind === "test" ? "test" : kind === "document" || kind === "source" ? "knowledge" : "requirement";
}

function reviewRole(kind: ImpactEvidenceKind): ImpactFinding["suggestedRole"] {
  return kind === "code" || kind === "repository" ? "Tech" : kind === "test" ? "Test" : kind === "task" ? "PM" : "BA";
}

export function buildImpactReport(bundle: ImpactEvidenceBundle, manifest: AgentManifest, model: ModelImpactOutput | null, modelStatus: ImpactReport["modelStatus"], modelName: string | null, stale = false): ImpactReport {
  const changeItems = model?.changeItems.map((item, index) => ({ id: `C${index + 1}`, text: item.text })) ?? [{ id: "C1", text: bundle.proposal || bundle.requirement.title }];
  const findings: ImpactFinding[] = bundle.evidence.filter(item => item.relation !== "baseline").map((item, index) => ({
    id: `F${index + 1}`, changeItemIds: [], dimension: dimension(item.kind), targetRef: { kind: item.kind, id: item.recordId, url: item.url },
    claim: item.relation === "direct" ? `${item.title} is linked to the requirement.` : item.relation === "text_match" ? `${item.title} matched the analysis text.` : `${item.title} shares ${item.path[1]} with the requirement.`,
    mechanism: item.relation === "direct" ? "Recorded direct link" : item.relation === "text_match" ? "Text search lead" : "Shared linked object",
    path: item.path, relation: item.relation === "direct" ? "explicit" : item.relation === "text_match" ? "text_lead" : "shared",
    evidenceClass: item.relation === "direct" ? "direct_link" : "indirect_candidate", evidenceIds: [item.id], businessSeverity: null, reviewPriority: "medium",
    assumptions: [], verificationAction: item.kind === "test" ? "Review the case steps and expected result against the analyzed requirement." : "Verify whether this record's behavior must change.",
    suggestedRole: reviewRole(item.kind),
  }));
  if (model && !stale) for (const item of model.hypotheses) findings.push({
    id: `F${findings.length + 1}`, changeItemIds: [item.changeItemId], dimension: "business", targetRef: null,
    claim: item.claim, mechanism: "Model hypothesis from cited evidence", path: [], relation: "hypothesis", evidenceClass: "unverified",
    evidenceIds: item.evidenceIds, businessSeverity: null, reviewPriority: "medium", assumptions: [], verificationAction: item.verificationAction, suggestedRole: "BA",
  });
  const evidence = bundle.evidence.map(item => ({ id: item.id, kind: item.kind, recordId: item.recordId, title: item.title,
    url: item.url, summary: item.summary, revision: item.revision, relation: item.relation, path: item.path }));
  return { revision: 1, requirement: bundle.requirement, change: bundle.change, proposal: bundle.proposal, changeItems,
    status: stale ? "stale" : model ? "ready_for_review" : "limited", modelStatus,
    reviewStatus: "pending", findings, gaps: bundle.gaps, coverage: { evidenceCount: bundle.evidence.length, truncated: bundle.truncated,
      sources: [...new Set(bundle.evidence.map(item => item.kind))], searchedSources: true, excluded: ["Git diff/PR", "CI", "external systems", "unsupported source formats"],
      unverifiedDimensions: (["business", "requirement", "delivery", "technical", "test", "knowledge", "operation"] as const).filter(value => !findings.some(item => item.dimension === value && item.evidenceClass !== "unverified")) },
    evidence, evidenceDigest: bundle.digest, agentRef: manifest.agentRef,
    assetRefs: { configurationRef: manifest.configurationRef, toolRefs: [...manifest.toolRefs], skillRefs: [...manifest.skillRefs], skillDigest: manifest.skillDigest },
    model: modelName, generatedAt: new Date().toISOString() };
}

export function saveImpactReport(turnId: number, actorId: number, report: ImpactReport): number {
  const user = get<User>("SELECT * FROM users WHERE id=? AND active=1", actorId);
  if (!user || !can(user, "ai.ask")) throw new Error("Permission denied.");
  const turn = get<{ id: number; user_id: number }>("SELECT t.id,h.user_id FROM ask_turns t JOIN ask_threads h ON h.id=t.thread_id WHERE t.id=?", turnId);
  if (!turn || turn.user_id !== actorId) throw new Error("Question not found.");
  const existing = get<{ id: number }>("SELECT id FROM ba_impact_reports WHERE ask_turn_id=?", turnId);
  if (existing) return existing.id;
  const id = run(`INSERT INTO ba_impact_reports (project_id,actor_id,ask_turn_id,requirement_id,change_request_id,revision,evidence_digest,report_json,created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`, currentWorkspaceId(), actorId, turnId, report.requirement.id, report.change?.id ?? null, report.revision,
    report.evidenceDigest, JSON.stringify(report), report.generatedAt).lastInsertRowid;
  logAudit(user, "generated", "ba_impact_report", id, `Generated requirement impact report for ${report.requirement.key}`);
  return id;
}

export function getImpactReport(id: number, actorId: number): { id: number; report: ImpactReport } | null {
  const user = get<User>("SELECT * FROM users WHERE id=? AND active=1", actorId);
  if (!user || !can(user, "ai.ask")) throw new Error("Permission denied.");
  const row = get<{ id: number; report_json: string }>("SELECT id,report_json FROM ba_impact_reports WHERE id=? AND actor_id=?", id, actorId);
  return row ? { id: row.id, report: JSON.parse(row.report_json) as ImpactReport } : null;
}

export function renderImpactAnswer(report: ImpactReport, reportId: number, locale: Locale): string {
  const zh = locale === "zh-CN";
  const status = zh ? { limited: "有限分析；模型语义推断未完成", ready_for_review: "待人工评审", stale: "分析时资料已变化；请重新运行" }[report.status]
    : { limited: "Limited analysis; model interpretation did not complete", ready_for_review: "Ready for human review", stale: "Evidence changed during analysis; rerun this report" }[report.status];
  const direct = report.findings.filter(item => item.evidenceClass === "direct_link").length;
  const indirect = report.findings.filter(item => item.evidenceClass === "indirect_candidate").length;
  const hypotheses = report.findings.filter(item => item.evidenceClass === "unverified").length;
  return zh
    ? `### ${report.requirement.key} 需求影响范围分析\n\n**状态：${status}**\n\n${report.proposal ? `拟议变化：${report.proposal}` : `分析对象：${report.requirement.title}`}\n\n已记录的直接关联 ${direct} 项；间接线索 ${indirect} 项；待核实假设 ${hypotheses} 项。关联不等于确认受影响。\n\n[查看逐项报告与证据](/ba/impact/${reportId})`
    : `### ${report.requirement.key} requirement impact scope\n\n**Status: ${status}**\n\n${report.proposal ? `Proposal: ${report.proposal}` : `Analysis target: ${report.requirement.title}`}\n\nRecorded direct links: ${direct}; indirect leads: ${indirect}; unverified hypotheses: ${hypotheses}. A link does not confirm an impact.\n\n[Open the itemized report and evidence](/ba/impact/${reportId})`;
}
