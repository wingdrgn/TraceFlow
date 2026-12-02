"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/i18n/provider";
import { Alert, Button } from "@/components/ui";
import type { KnowledgeCandidate, SourceBuildEvent, SourceBuildRun } from "@/lib/agent/source-knowledge";
import type { SourceProcessingRun } from "@/lib/source-processing";

type Payload = { run: SourceBuildRun; events: SourceBuildEvent[]; candidates: KnowledgeCandidate[]; error?: string };

export function SourceKnowledgeBuild({ sourceId, processing, initialRun, initialEvents, initialCandidates, canBuild, modelConfigured }: {
  sourceId: number;
  processing: SourceProcessingRun | null;
  initialRun: SourceBuildRun | null;
  initialEvents: SourceBuildEvent[];
  initialCandidates: KnowledgeCandidate[];
  canBuild: boolean;
  modelConfigured: boolean;
}) {
  const { t, locale } = useI18n();
  const label = (zh: string, en: string) => locale === "zh-CN" ? zh : en;
  const router = useRouter();
  const [build, setBuild] = useState(initialRun);
  const [events, setEvents] = useState(initialEvents);
  const [candidates, setCandidates] = useState(initialCandidates);
  const [selected, setSelected] = useState<number[]>(initialCandidates.filter(item => item.verification === "supported" && item.review !== "rejected").map(item => item.id));
  const [error, setError] = useState("");
  const active = useRef(false);

  async function readPayload(response: Response): Promise<Payload> {
    const body = await response.json() as Payload;
    if (!response.ok) throw new Error(body.error || "Knowledge build failed.");
    return body;
  }

  async function advance(runId: number): Promise<void> {
    if (active.current) return;
    active.current = true;
    try {
      let current: SourceBuildRun | null = null;
      do {
        const result = await readPayload(await fetch(`/api/sources/${sourceId}/knowledge/step`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ runId }),
        }));
        current = result.run;
        setBuild(result.run);
        setEvents(result.events);
        setCandidates(result.candidates);
        setSelected(result.candidates.filter(item => item.verification === "supported").map(item => item.id));
      } while (current?.status === "running" && current.review_state !== "awaiting");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Knowledge build failed.");
    } finally {
      active.current = false;
    }
  }

  useEffect(() => {
    if (initialRun?.status === "running" && initialRun.review_state !== "awaiting" && canBuild && modelConfigured) void advance(initialRun.id);
    // Resume only when the source/run identity changes, not after every progress update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId, initialRun?.id]);

  async function start(): Promise<void> {
    setError("");
    try {
      const result = await readPayload(await fetch(`/api/sources/${sourceId}/knowledge`, { method: "POST" }));
      setBuild(result.run);
      setEvents(result.events);
      setCandidates(result.candidates);
      if (result.run.status === "running" && result.run.review_state !== "awaiting") await advance(result.run.id);
      else router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Knowledge build failed.");
    }
  }

  async function publish(): Promise<void> {
    if (!build) return;
    setError("");
    try {
      const result = await readPayload(await fetch(`/api/sources/${sourceId}/knowledge/publish`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ runId: build.id, approvedIds: selected }),
      }));
      setBuild(result.run); setEvents(result.events); setCandidates(result.candidates); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Knowledge publication failed."); }
  }

  return <div className="space-y-3 text-xs">
    {processing ? <div className="grid grid-cols-2 gap-2">
      <div className="rounded-md bg-muted/50 p-2"><span className="block text-muted-foreground">{t("Original files")}</span><strong className="text-sm">{processing.total_files}</strong></div>
      <div className="rounded-md bg-muted/50 p-2"><span className="block text-muted-foreground">{t("Parsed text files")}</span><strong className="text-sm">{processing.parsed_files}</strong></div>
      <div className="rounded-md bg-muted/50 p-2"><span className="block text-muted-foreground">{t("Prepared chunks")}</span><strong className="text-sm">{processing.chunk_count}</strong></div>
      <div className="rounded-md bg-muted/50 p-2"><span className="block text-muted-foreground">{t("Original-only files")}</span><strong className="text-sm">{processing.unsupported_files}</strong></div>
    </div> : <p>{t("No published source processing yet.")}</p>}
    {processing && <p className="text-muted-foreground">{t("Processor version")}: {processing.processor_version}. {t("Imported content is parsed once per source version; the question chain can later reuse the saved results.")}</p>}
    {canBuild && processing && processing.chunk_count > 0 && <div className="space-y-2 border-t border-border pt-3">
      <p className="text-muted-foreground">{t("Building semantic knowledge sends every indexed text chunk of this source to the configured model endpoint. Start only for approved material.")}</p>
      {!modelConfigured && <Alert tone="amber">{t("Configure a model endpoint to run the knowledge agent.")}</Alert>}
      <Button type="button" size="sm" variant="primary" disabled={!modelConfigured || active.current || build?.status === "completed" || build?.review_state === "awaiting"} onClick={start}>
        {build?.review_state === "awaiting" ? label("等待审核", "Awaiting review") : t(build?.status === "failed" ? "Resume knowledge build" : build?.status === "running" ? "Building knowledge…" : build?.status === "completed" ? "Knowledge build complete" : "Build knowledge from this source")}
      </Button>
    </div>}
    {build && <div className="space-y-2 rounded-md border border-border p-3">
      <p><strong>{t("Knowledge build")}</strong> · {build.review_state === "awaiting" ? label("等待审核", "Awaiting review") : t(build.status === "completed" ? "Completed" : build.status === "failed" ? "Failed" : "Processing")} · {build.processed_chunks}/{build.total_chunks} {t("chunks")}</p>
      <Link href={`/runs/source/${build.id}`} className="text-primary underline">{label("查看运行详情", "View run details")}</Link>
      <div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${build.total_chunks ? build.processed_chunks / build.total_chunks * 100 : 0}%` }} /></div>
      {build.error && <p className="text-rose-600">{build.error}</p>}
      {events.length > 0 && <ol className="max-h-40 space-y-1 overflow-auto text-muted-foreground">{events.map(item => <li key={item.id}>{item.stage}: {item.detail}</li>)}</ol>}
    </div>}
    {build?.review_state === "awaiting" && canBuild && <div className="space-y-2 rounded-md border border-border p-3">
      <p className="font-semibold">{label("审核候选知识", "Review knowledge candidates")}</p>
      <p className="text-muted-foreground">{label("仅勾选有足够原文依据的候选。发布后正式问答才能使用这些知识。", "Select candidates supported by the source. Formal Q&A can use them after publication.")}</p>
      <div className="max-h-80 space-y-2 overflow-auto">{candidates.map(item => <label key={item.id} className="block rounded border border-border p-2">
        <span className="flex gap-2"><input type="checkbox" disabled={item.verification !== "supported"} checked={selected.includes(item.id)} onChange={event => setSelected(previous => event.target.checked ? [...previous, item.id] : previous.filter(id => id !== item.id))} /><strong>{item.fact}</strong></span>
        <span className="block text-muted-foreground">{item.relative_path} · L{item.line_number}: {item.quote}</span>
        {item.reason && <span className="block text-rose-600">{item.reason}</span>}
      </label>)}</div>
      <Button type="button" size="sm" variant="primary" onClick={() => void publish()}>{label("发布所选知识", "Publish selected knowledge")} ({selected.length})</Button>
    </div>}
    {error && <Alert tone="red">{error}</Alert>}
  </div>;
}
