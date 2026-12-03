import { OpenAIProvider, Runner } from "@openai/agents";
import type { AgentManifest } from "@/agent/contracts/asset";
import { validateBaManifest } from "@/agent/registry";
import { composeBaTraceabilityAgent } from "@/agent/composition/ba-traceability";
import { authorizedTraceabilityRead, type RequirementTraceabilityToolContext } from "@/agent/tools/requirements/read-traceability";
import { getLlmConfig } from "@/lib/llm";
import type { Locale } from "@/lib/i18n";
import type { AskCitation } from "@/lib/ask-conversation";
import type { RequirementTraceability } from "@/modules/requirements/read-traceability";

export interface RequirementTraceabilityReviewResult {
  answer: string;
  mode: "llm" | "fallback";
  model: string | null;
  citations: AskCitation[];
  event: string;
}

function citationsFor(trace: RequirementTraceability | null): AskCitation[] {
  if (!trace) return [];
  return [
    { type: "requirement", title: `${trace.requirement.key} · ${trace.requirement.title}`, summary: trace.requirement.status, url: trace.requirement.url },
    ...trace.materials.slice(0, 6).map(item => ({ type: item.type, title: item.title, summary: item.summary, url: item.url })),
    ...trace.tasks.slice(0, 8).map(item => ({ type: "task", title: `${item.key} · ${item.title}`, summary: item.status, url: item.url })),
    ...trace.codeModules.slice(0, 8).map(item => ({ type: "code", title: `${item.key} · ${item.name}`, summary: "", url: item.url })),
    ...trace.testCases.slice(0, 8).map(item => ({ type: "test", title: `${item.key} · ${item.title}`, summary: `${item.status} · ${item.lastResult}`, url: item.url })),
  ];
}

function localAnswer(trace: RequirementTraceability | null, locale: Locale): string {
  if (!trace) return locale === "zh-CN" ? "当前 Workspace 中找不到对应需求。请补充功能名称或业务场景。" : "The matching requirement was not found in this Workspace. Add a feature name or business scenario.";
  const zh = locale === "zh-CN";
  const gapLabels: Record<string, [string, string]> = {
    no_linked_tasks: ["缺少关联任务", "No linked Tasks"],
    no_linked_code_modules: ["缺少关联代码模块", "No linked code modules"],
    no_linked_test_cases: ["缺少关联测试用例", "No linked test cases"],
    blocked_task: ["存在阻塞任务", "A linked Task is blocked"],
    failed_or_blocked_test: ["存在失败或阻塞的测试用例", "A linked test case failed or is blocked"],
  };
  const gaps = trace.gaps.length ? trace.gaps.map(item => gapLabels[item]?.[zh ? 0 : 1] ?? item).join(zh ? "；" : "; ") : (zh ? "未发现上述追溯缺口" : "No listed traceability gaps found");
  return zh
    ? `模型不可用；以下基于当前 Workspace 的已保存资料：\n\n**${trace.requirement.key} · ${trace.requirement.title}**（${trace.requirement.status}）[查看需求](${trace.requirement.url})\n\n关联任务：${trace.counts.tasks}；代码模块：${trace.counts.codeModules}；测试用例：${trace.counts.testCases}；相关文档和 Source 片段：${trace.materials.length}。\n\n**需核查**：${gaps}。关联用例不代表测试已执行或通过。`
    : `The model is unavailable. This review uses saved material in the current Workspace.\n\n**${trace.requirement.key} · ${trace.requirement.title}** (${trace.requirement.status}) [View requirement](${trace.requirement.url})\n\nLinked Tasks: ${trace.counts.tasks}; code modules: ${trace.counts.codeModules}; test cases: ${trace.counts.testCases}; related documents and Source excerpts: ${trace.materials.length}.\n\n**Review**: ${gaps}. A linked test case does not prove that a test ran or passed.`;
}

export async function runBaTraceabilityReview(manifest: AgentManifest, question: string, locale: Locale): Promise<RequirementTraceabilityReviewResult> {
  let observed: RequirementTraceability | null = null;
  const context: RequirementTraceabilityToolContext = {
    actorId: manifest.actorId,
    workspaceId: manifest.workspaceId,
    requirementKey: manifest.requirementKey,
    onRead: result => { observed = result; },
  };
  const { configuration } = validateBaManifest(manifest);
  const baseline = authorizedTraceabilityRead(context, manifest.requirementKey);
  const config = getLlmConfig();
  if (!config) return { answer: localAnswer(baseline, locale), mode: "fallback", model: null, citations: citationsFor(baseline), event: "No model endpoint configured; local BA review used." };
  try {
    const provider = new OpenAIProvider({ apiKey: config.apiKey, baseURL: config.baseUrl, useResponses: false });
    const runner = new Runner({ modelProvider: provider, tracingDisabled: true });
    const agent = composeBaTraceabilityAgent(manifest, context, config.model);
    const result = await runner.run(agent, `Requirement key: ${manifest.requirementKey}\nQuestion: ${question}\nAnswer in ${locale === "zh-CN" ? "Simplified Chinese" : "English"}.`, {
      maxTurns: configuration.maxTurns,
      signal: AbortSignal.timeout(configuration.maxDurationMs),
    });
    if (!observed || typeof result.finalOutput !== "string" || !result.finalOutput.trim()) throw new Error("BA Agent did not produce a grounded answer.");
    const current = authorizedTraceabilityRead(context, manifest.requirementKey);
    if (JSON.stringify(current) !== JSON.stringify(baseline)) return {
      answer: localAnswer(current, locale), mode: "fallback", model: null, citations: citationsFor(current), event: "Requirement links changed during BA review; current local records used.",
    };
    return { answer: result.finalOutput.trim(), mode: "llm", model: config.model, citations: citationsFor(current), event: "BA Agent completed a read-only requirement review." };
  } catch {
    const current = authorizedTraceabilityRead(context, manifest.requirementKey);
    return { answer: localAnswer(current, locale), mode: "fallback", model: null, citations: citationsFor(current), event: "Model unavailable; local BA review used." };
  }
}
