"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Send, Plus, Search, Sparkles, CheckCircle2, AlertCircle, LoaderCircle } from "lucide-react";
import { useI18n } from "@/components/i18n/provider";
import { Alert, Markdown } from "@/components/ui";
import type { AskEvent, AskThread, AskTurn } from "@/lib/ask-conversation";

type Detail = { thread: AskThread; turns: AskTurn[]; threads: AskThread[] };

export function AskPanel({ initialThreads, initialDetail, modelConfigured }: {
  initialThreads: AskThread[]; initialDetail: { thread: AskThread; turns: AskTurn[] } | null; modelConfigured: boolean;
}) {
  const { t, locale } = useI18n();
  const [threads, setThreads] = useState(initialThreads);
  const [selected, setSelected] = useState(initialDetail?.thread.id ?? null);
  const [turns, setTurns] = useState(initialDetail?.turns ?? []);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const running = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const selectedRef = useRef(selected);
  const initialUnfinishedTurnId = useRef(initialDetail?.turns.findLast(item => item.status === "pending" || item.status === "composing")?.id);
  selectedRef.current = selected;

  function eventDescription(item: AskEvent): string {
    if (item.stage === "queued") return (item.detail.startsWith("BA ") || item.detail.startsWith("Requirement ")) ? t("Requirement review queued.") : t("Question saved and queued for retrieval.");
    if (item.stage === "ba_started") return t("Requirement Traceability Analyst is reviewing the requirement.");
    if (item.stage === "ba_review") return t("Requirement review saved.");
    if (item.stage === "retrieved") return t("Found {count} evidence items in saved Workspace knowledge.", { count: Number(item.detail.match(/:\s*(\d+) evidence/)?.[1] ?? 0) });
    if (item.stage === "composing") return t("Preparing the answer from retrieved evidence.");
    if (item.stage === "model_fallback") return t("Model unavailable; local evidence used.");
    if (item.stage === "completed") return t("Answer and source links saved.");
    if (item.stage === "retry") return t("Retrying with current Workspace knowledge.");
    if (item.stage === "refresh_evidence") return t("Source changed; searching the current version again.");
    return item.detail;
  }

  async function json(response: Response): Promise<Record<string, unknown>> {
    if (response.redirected) throw new Error(t("Your session expired. Sign in again."));
    const body = await response.json() as Record<string, unknown>;
    if (!response.ok) throw new Error(t(String(body.error || "Request failed.")));
    return body;
  }

  function updateTurn(turn: AskTurn) {
    if (selectedRef.current !== turn.thread_id) return;
    setTurns(previous => previous.map(item => item.id === turn.id ? turn : item));
  }

  async function advance(turnId: number) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      let turn: AskTurn;
      do {
        const body = await json(await fetch(`/api/ask/turns/${turnId}/step`, { method: "POST" }));
        turn = body.turn as AskTurn;
        updateTurn(turn);
        if (turn.agent_ref && turn.status === "composing") await new Promise(resolve => setTimeout(resolve, 500));
      } while (turn.status === "pending" || turn.status === "composing");
      if (turn.status === "failed") setError(turn.error);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Request failed."));
    } finally { running.current = false; setBusy(false); }
  }

  useEffect(() => {
    const turnId = initialUnfinishedTurnId.current;
    if (turnId === undefined) return;
    initialUnfinishedTurnId.current = undefined;
    void advance(turnId);
  });

  async function openThread(id: number) {
    setError("");
    try {
      const body = await json(await fetch(`/api/ask?thread=${id}`));
      const detail = body as unknown as Detail;
      setSelected(id); selectedRef.current = id;
      setTurns(detail.turns); setThreads(detail.threads);
      window.history.pushState(null, "", `/ask?thread=${id}`);
      const unfinished = detail.turns.findLast(item => item.status === "pending" || item.status === "composing");
      if (unfinished) void advance(unfinished.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("Request failed.")); }
  }

  function newChat() {
    setSelected(null); selectedRef.current = null; setTurns([]); setQuestion(""); setError("");
    window.history.pushState(null, "", "/ask");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = question.trim();
    if (!content || busy) return;
    setBusy(true); setError("");
    try {
      const body = await json(await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: content, threadId: selected }) }));
      const detail = body.detail as { thread: AskThread; turns: AskTurn[] };
      const turn = body.turn as AskTurn;
      setSelected(detail.thread.id); selectedRef.current = detail.thread.id;
      setThreads(body.threads as AskThread[]); setTurns(detail.turns); setQuestion("");
      window.history.pushState(null, "", `/ask?thread=${detail.thread.id}`);
      setBusy(false);
      await advance(turn.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("Request failed.")); setBusy(false); }
  }

  const mentionQuery = /^@([\w-]*)$/.exec(question)?.[1].toLowerCase();
  const showAgentMention = !mentionDismissed && mentionQuery !== undefined && ("requirement-traceability".startsWith(mentionQuery) || "ba".startsWith(mentionQuery));

  function chooseAgent() {
    setQuestion("@requirement-traceability ");
    setMentionDismissed(false);
    composer.current?.focus();
  }

  async function retry(id: number) {
    setError("");
    try {
      const body = await json(await fetch(`/api/ask/turns/${id}/retry`, { method: "POST" }));
      updateTurn(body.turn as AskTurn);
      await advance(id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("Request failed.")); }
  }

  return <div className="grid h-[calc(100dvh-3.5rem)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-card lg:grid-cols-[230px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
    <aside className="border-b border-border bg-muted/25 p-3 lg:border-b-0 lg:border-r">
      <button type="button" onClick={newChat} className="flex w-full items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-left text-sm font-medium hover:bg-muted"><Plus className="h-4 w-4" />{t("New conversation")}</button>
      <p className="mt-5 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("Recent conversations")}</p>
      <nav className="mt-2 max-h-40 space-y-1 overflow-auto lg:max-h-[58vh]" aria-label={t("Recent conversations")}>
        {threads.map(thread => <button key={thread.id} type="button" onClick={() => void openThread(thread.id)} className={`block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-muted ${selected === thread.id ? "bg-primary/10 font-medium text-primary" : "text-foreground"}`} title={thread.title}>{thread.title}</button>)}
        {!threads.length && <p className="px-3 py-3 text-xs text-muted-foreground">{t("No conversations yet")}</p>}
      </nav>
    </aside>
    <section className="flex min-h-0 min-w-0 flex-col">
      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-4 py-6 sm:px-8" aria-live="polite">
        {!turns.length && <div className="flex min-h-[300px] flex-col items-center justify-center text-center"><div className="rounded-2xl bg-primary/10 p-3 text-primary"><Sparkles className="h-7 w-7" /></div><h2 className="mt-5 text-xl font-semibold">{t("Ask your Workspace knowledge")}</h2><p className="mt-2 max-w-md text-sm text-muted-foreground">{t("Answers use saved source processing and project records. Each answer shows its search and citation trail.")}</p></div>}
        {turns.map(turn => <div key={turn.id} className="mx-auto max-w-3xl space-y-4">
          <div className="ml-auto max-w-[85%] rounded-2xl bg-muted px-4 py-3 text-sm whitespace-pre-wrap">{turn.question}</div>
          <div className="space-y-3"><div className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Sparkles className="h-4 w-4 text-primary" />{turn.agent_ref ? t("Requirement Traceability Analyst") : "TraceFlow"}</div>
            <div className="rounded-xl border border-border bg-background p-4">
              <details open={turn.status !== "completed"} className="mb-3"><summary className="cursor-pointer text-xs font-medium text-muted-foreground">{t("Execution trail")} · {turn.status === "completed" ? t("Complete") : turn.status === "failed" ? t("Failed") : t("In progress")}</summary>
                <ol className="mt-3 space-y-2 border-l border-border pl-4 text-xs text-muted-foreground">{turn.events.map(item => <li key={item.id} className="relative before:absolute before:-left-[21px] before:top-1 before:h-2 before:w-2 before:rounded-full before:bg-primary"><span className="font-medium text-foreground">{t(item.stage)}</span> · {eventDescription(item)}</li>)}</ol>
              </details>
              <Link href={`/runs/ask/${turn.id}`} className="mb-3 block text-xs text-primary hover:underline">{locale === "zh-CN" ? "查看运行详情" : "View run details"}</Link>
              {turn.status === "pending" || turn.status === "composing" ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />{t(turn.agent_ref ? "Requirement Traceability Analyst is reviewing the requirement." : turn.status === "pending" ? "Searching saved knowledge…" : "Composing an evidence-grounded answer…")}</p> : turn.status === "failed" ? <div className="flex items-center gap-2 text-sm text-rose-600"><AlertCircle className="h-4 w-4" />{t(turn.error)}<button type="button" onClick={() => void retry(turn.id)} className="ml-2 text-primary underline">{t("Retry")}</button></div> : <><div className="prose prose-sm max-w-none dark:prose-invert"><Markdown content={turn.answer} /></div><p className="mt-3 flex items-center gap-1 text-[11px] text-muted-foreground"><CheckCircle2 className="h-3.5 w-3.5" />{turn.mode === "llm" ? t("Answered with {model}", { model: turn.model ?? "" }) : t(turn.agent_ref ? "Local requirement review" : "Local evidence response")}</p></>}
            </div>
            {turn.citations.length > 0 && <div className="rounded-xl border border-border p-4"><p className="text-xs font-semibold">{t("Sources")} · {turn.citations.length}</p><ol className="mt-2 space-y-2">{turn.citations.map((citation, index) => <li key={`${turn.id}-${index}`} className="text-xs"><Link href={citation.url} className="font-medium text-primary hover:underline">[{index + 1}] {citation.title}</Link><p className="mt-0.5 line-clamp-2 text-muted-foreground">{citation.summary}</p></li>)}</ol></div>}
          </div>
        </div>)}
      </div>
      {error && <div className="px-5"><Alert tone="red">{error}</Alert></div>}
      <form onSubmit={submit} className="border-t border-border bg-card p-4 sm:px-8">
        {showAgentMention && <div role="listbox" aria-label={t("Mention an Agent")} className="mx-auto mb-2 max-w-3xl rounded-xl border border-border bg-background p-1 shadow-sm"><button type="button" role="option" aria-selected="true" onClick={chooseAgent} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"><span className="font-medium">{t("Requirement Traceability Analyst")}</span><span className="ml-2 text-xs text-muted-foreground">{t("Review requirement traceability")}</span></button></div>}
        <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-border bg-background px-4 py-3 shadow-sm focus-within:border-primary"><Search className="mb-1 h-4 w-4 shrink-0 text-muted-foreground" /><textarea ref={composer} value={question} onChange={event => { setQuestion(event.target.value); setMentionDismissed(false); }} onKeyDown={event => { if (showAgentMention && event.key === "Escape") { event.preventDefault(); setMentionDismissed(true); return; } if (showAgentMention && (event.key === "Enter" || event.key === "ArrowDown")) { event.preventDefault(); chooseAgent(); return; } if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} rows={2} maxLength={2000} placeholder={t("Ask about imported sources or project work…")} aria-label={t("Question")} aria-autocomplete="list" className="max-h-40 min-h-10 w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground" /><button type="submit" disabled={busy || !question.trim()} aria-label={t("Send question")} className="mb-0.5 rounded-full bg-primary p-2 text-primary-foreground disabled:opacity-40"><Send className="h-4 w-4" /></button></div><p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-muted-foreground">{t("Type @ to choose an Agent. Include a requirement key such as REQ-001.")} {t(/^@(?:ba|requirement-traceability)\b/i.test(question) ? modelConfigured ? "The selected requirement links will be sent to the configured model." : "Saved requirement links will be reviewed locally without a model." : modelConfigured ? "Saved evidence and recent conversation will be sent to the configured model; original files are not reparsed." : "Only saved Workspace evidence is searched; original files are not reparsed during questions.")}</p>
      </form>
    </section>
  </div>;
}
