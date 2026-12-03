import { OpenAIProvider, Runner } from "@openai/agents";
import type { AgentManifest } from "@/agent/contracts/asset";
import { composeBaImpactAgent } from "@/agent/composition/ba-impact";
import { authorizedImpactRead, type ImpactToolContext } from "@/agent/tools/requirements/read-impact-evidence";
import { businessAnalystConfiguration } from "@/agent/configurations/business-analyst";
import { baManifestRefs } from "@/agent/registry";
import { getLlmConfig, tryParseJson } from "@/lib/llm";
import type { AskCitation } from "@/lib/ask-conversation";
import type { Locale } from "@/lib/i18n";
import { buildImpactReport, parseModelImpactOutput, type ImpactReport } from "@/modules/requirements/impact-report";
import type { ImpactEvidenceBundle } from "@/modules/requirements/impact-analysis";
import { searchRepositoryImpactEvidence } from "@/modules/repositories/search-impact-evidence";
import { readRepositoryFile } from "@/lib/local-repositories";

export interface BaImpactResult {
  report: ImpactReport;
  citations: AskCitation[];
  mode: "llm" | "fallback";
  model: string | null;
  event: string;
}

export async function runBaImpactAnalysis(manifest: AgentManifest, locale: Locale): Promise<BaImpactResult> {
  if (manifest.agentRef !== baManifestRefs.agentRef || manifest.capability !== "impact") throw new Error("Invalid BA impact capability.");
  let observed: ImpactEvidenceBundle | null = null;
  const context: ImpactToolContext = { actorId: manifest.actorId, workspaceId: manifest.workspaceId, requirementKey: manifest.requirementKey,
    changeKey: manifest.changeKey, proposal: manifest.proposal ?? "", onRead: result => { observed = result; } };
  const baseline = authorizedImpactRead(context, manifest.requirementKey);
  if (!baseline) throw new Error("Requirement not found in the current Workspace.");
  const repositorySearch = await searchRepositoryImpactEvidence(`${baseline.requirement.title} ${baseline.proposal || baseline.requirement.description} ${baseline.evidence.filter(item => item.kind === "code").map(item => item.title).join(" ")}`);
  context.repositoryEvidence = repositorySearch.evidence.map((item, index) => ({ ...item, id: `E${baseline.evidence.length + index + 1}` }));
  baseline.evidence.push(...context.repositoryEvidence);
  baseline.truncated ||= repositorySearch.truncated;
  const config = getLlmConfig();
  let output = null;
  let modelStatus: ImpactReport["modelStatus"] = "not_called";
  if (config && (!context.repositoryEvidence.length || process.env.TRACEFLOW_ALLOW_REPOSITORY_MODEL_CONTEXT === "1")) {
    modelStatus = "failed";
    try {
      const provider = new OpenAIProvider({ apiKey: config.apiKey, baseURL: config.baseUrl, useResponses: false });
      const runner = new Runner({ modelProvider: provider, tracingDisabled: true });
      const agent = composeBaImpactAgent(manifest, context, config.model);
      const analysisTarget = baseline.proposal ? `Proposed change: ${baseline.proposal}` : `Current requirement: ${baseline.requirement.title}\n${baseline.requirement.description}\nAnalyze its potential impact scope. For changeItems, quote exact short excerpts from the requirement title or description.`;
      const result = await runner.run(agent, `Requirement key: ${manifest.requirementKey}\n${analysisTarget}\nUse the Tool and return the requested JSON. Write claim and verificationAction in ${locale === "zh-CN" ? "Simplified Chinese" : "English"}.`,
        { maxTurns: businessAnalystConfiguration.maxTurns, signal: AbortSignal.timeout(businessAnalystConfiguration.maxDurationMs) });
      if (observed && typeof result.finalOutput === "string") {
        output = parseModelImpactOutput(tryParseJson<unknown>(result.finalOutput), baseline);
        if (output) modelStatus = "succeeded";
      }
    } catch {
      output = null;
    }
  }
  const current = authorizedImpactRead(context, manifest.requirementKey);
  if (!current) throw new Error("Requirement not found in the current Workspace.");
  current.truncated ||= repositorySearch.truncated;
  let repositoryStale = false;
  for (const evidence of context.repositoryEvidence) {
    try {
      const file = await readRepositoryFile(evidence.recordId, evidence.path[1]);
      if (file.sha256 !== evidence.revision.split(":")[0]) repositoryStale = true;
    } catch { repositoryStale = true; }
  }
  const stale = current.digest !== baseline.digest || repositoryStale;
  const report = buildImpactReport(stale ? current : baseline, manifest, stale ? null : output, modelStatus, config?.model ?? null, stale);
  const citations = report.evidence.slice(0, 32).map(item => ({ type: item.kind, title: item.title, summary: item.summary, url: item.url }));
  return { report, citations, mode: modelStatus === "succeeded" && !stale ? "llm" : "fallback", model: modelStatus === "succeeded" && !stale ? config?.model ?? null : null,
    event: stale ? "BA impact evidence changed during analysis." : modelStatus === "succeeded" ? "BA impact hypotheses passed evidence-reference validation." : "BA impact relationship inventory saved without validated model hypotheses." };
}
