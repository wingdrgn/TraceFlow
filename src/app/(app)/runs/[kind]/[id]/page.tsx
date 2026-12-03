import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { get } from "@/lib/db/client";
import { getSourceBuild, listKnowledgeCandidates } from "@/lib/agent/source-knowledge";
import { listWorkflowNodes } from "@/lib/agent/workflow-runtime";
import { PageHeader, SectionCard, buttonStyles } from "@/components/ui";
import { getI18n } from "@/lib/i18n/server";

export default async function RunPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const user = await requirePermission("ai.ask");
  const { locale } = await getI18n();
  const label = (zh: string, en: string) => locale === "zh-CN" ? zh : en;
  const { kind, id: rawId } = await params;
  const id = Number(rawId);
  if ((kind !== "source" && kind !== "ask") || !Number.isSafeInteger(id) || id <= 0) notFound();
  const sourceRun = kind === "source" ? getSourceBuild(id) : undefined;
  const askTurn = kind === "ask" ? get<{ id: number; question: string; answer: string; status: string; thread_id: number; agent_ref: string }>(`SELECT t.id,t.question,t.answer,t.status,t.thread_id,t.agent_ref
    FROM ask_turns t JOIN ask_threads h ON h.id=t.thread_id WHERE t.id=? AND h.user_id=?`, id, user.id) : undefined;
  if (!sourceRun && !askTurn) notFound();
  const nodes = listWorkflowNodes(kind, id);
  const candidates = sourceRun ? listKnowledgeCandidates(id) : [];
  return <div className="space-y-5">
    <PageHeader title={kind === "source" ? `${label("知识构建运行", "Knowledge run")} #${id}` : `${label("问答运行", "Answer run")} #${id}`} description={sourceRun ? `${sourceRun.processed_chunks}/${sourceRun.total_chunks} ${label("片段", "chunks")} · ${sourceRun.review_state === "awaiting" ? label("等待用户审核", "Awaiting review") : sourceRun.status}` : `${askTurn?.status} · ${askTurn?.question}`} actions={<Link href={kind === "ask" ? `/ask?thread=${askTurn?.thread_id}` : "/docs/sources"} className={buttonStyles({ size: "sm" })}>{label("返回", "Back")}</Link>} />
    <SectionCard title={askTurn?.agent_ref ? label("Agent 执行记录", "Agent execution record") : label("LangGraph 节点执行记录", "LangGraph node execution")} description={label("显示实际保存的输入范围、模型输出与工具结果；不显示模型内部推理。", "Shows recorded input scope, model output and tool results. Hidden model reasoning is not available.")}>
      <ol className="space-y-3">{nodes.map(node => <li key={node.id} className="rounded-lg border border-border p-3 text-sm">
        <div className="flex justify-between gap-2"><strong>{node.node}</strong><time className="text-xs text-muted-foreground">{node.created_at}</time></div>
        <details className="mt-2"><summary className="cursor-pointer text-xs text-primary">{label("输入范围与工具结果", "Input scope and tool results")}</summary>
          <p className="mt-2 text-xs font-medium">{label("输入范围", "Input scope")}</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">{JSON.stringify(JSON.parse(node.input_scope_json), null, 2)}</pre>
          {node.model_output && <><p className="mt-2 text-xs font-medium">{label("模型输出", "Model output")}</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">{node.model_output}</pre></>}
          <p className="mt-2 text-xs font-medium">{label("工具结果", "Tool results")}</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">{JSON.stringify(JSON.parse(node.tool_result_json), null, 2)}</pre>
        </details>
      </li>)}</ol>
      {!nodes.length && <p className="text-sm text-muted-foreground">{label("尚无节点记录。", "No node events yet.")}</p>}
    </SectionCard>
    {sourceRun && <SectionCard title={label("候选知识与审核结果", "Knowledge candidates and review")}><div className="space-y-2">{candidates.map(item => <div key={item.id} className="rounded border border-border p-3 text-sm">
      <strong>{item.fact}</strong><p className="text-xs text-muted-foreground">{item.verification} · {item.review}{item.reason ? ` · ${item.reason}` : ""}</p>
      <Link href={`/docs/sources/${get<{ source_id: number }>("SELECT source_id FROM source_versions WHERE id=?", item.source_version_id)?.source_id}?version=${item.source_version_id}&file=${item.source_file_id}#L${item.line_number}`} className="text-xs text-primary hover:underline">{item.relative_path} · L{item.line_number}: {item.quote}</Link>
    </div>)}</div></SectionCard>}
  </div>;
}
