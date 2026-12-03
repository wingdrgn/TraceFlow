"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Send, Plus, Sparkles, AlertCircle, LoaderCircle, ChevronDown, ChevronUp } from "lucide-react";
import { useI18n } from "@/components/i18n/provider";
import { Alert, Markdown } from "@/components/ui";
import type { AskEvent, AskThread, AskTurn } from "@/lib/ask-conversation";
import { AskAgentIdentity } from "@/components/features/kb/ask-agent-identity";

type Detail = { thread: AskThread; turns: AskTurn[]; threads: AskThread[] };

export function AskPanel({ initialThreads, initialDetail, modelConfigured, baAgentRef }: {
  initialThreads: AskThread[]; initialDetail: { thread: AskThread; turns: AskTurn[] } | null; modelConfigured: boolean; baAgentRef: string;
}) {
  const { t, locale } = useI18n();
  const [threads, setThreads] = useState(initialThreads);
  const [selected, setSelected] = useState(initialDetail?.thread.id ?? null);
  const [turns, setTurns] = useState(initialDetail?.turns ?? []);
  const [question, setQuestion] = useState("");
  const [showThreads, setShowThreads] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const running = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const selectedRef = useRef(selected);
  const initialUnfinishedTurnId = useRef(initialDetail?.turns.findLast(item => item.status === "pending" || item.status === "composing")?.id);
  selectedRef.current = selected;

  useEffect(() => {
    const field = composer.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
  }, [question]);

  useEffect(() => {
    if (nearBottom.current && messages.current) messages.current.scrollTop = messages.current.scrollHeight;
  }, [turns]);

  function renderQuestion(turn: AskTurn) {
    const mention = turn.agent_ref ? /^(@\S+)([\s\S]*)$/.exec(turn.question) : null;
    if (!mention) return turn.question;
    return <><span className="inline-block rounded-md bg-primary/10 px-1.5 py-0.5 font-medium text-primary ring-1 ring-inset ring-primary/20">{mention[1]}</span>{mention[2]}</>;
  }

  function eventDescription(item: AskEvent): string {
    if (item.stage === "queued") return item.detail.startsWith("BA impact") ? t("BA impact analysis queued.") : (item.detail.startsWith("BA ") || item.detail.startsWith("Requirement ")) ? t("Requirement review queued.") : t("Question saved; choosing how to answer.");
    if (item.stage === "ba_started") return item.detail.includes("impact") ? t("BA is analyzing requirement impact.") : t("BA Agent is reviewing the requirement.");
    if (item.stage === "ba_review") return item.detail.includes("impact") ? t("BA impact report saved.") : t("Requirement review saved.");
    if (item.stage === "retrieved") return t("Found {count} evidence items in saved Workspace knowledge.", { count: Number(item.detail.match(/:\s*(\d+) evidence/)?.[1] ?? 0) });
    if (item.stage === "composing") return t("Preparing the answer from retrieved evidence.");
    if (item.stage === "model_fallback") return t("Model unavailable; local evidence used.");
    if (item.stage === "completed") return t("Answer and source links saved.");
    if (item.stage === "retry") return t("Retrying the selected answer route.");
    if (item.stage === "refresh_evidence") return t("Source changed; searching the current version again.");
    if (item.stage === "routed") return t("Answer route selected.");
    if (item.stage === "planner_succeeded") return t("Question interpreted by the model.");
    if (item.stage === "planner_failed") return t("Question model unavailable; checking exact project identifiers.");
    if (item.stage === "general_started") return t("Asking the model without Workspace records.");
    if (item.stage === "model_output_rejected") return t("Model answer lacked valid Workspace citations; local excerpts used.");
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
      setShowThreads(false); nearBottom.current = true;
      window.history.pushState(null, "", `/ask?thread=${id}`);
      const unfinished = detail.turns.findLast(item => item.status === "pending" || item.status === "composing");
      if (unfinished) void advance(unfinished.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("Request failed.")); }
  }

  function newChat() {
    setSelected(null); selectedRef.current = null; setTurns([]); setQuestion(""); setShowThreads(false); setError("");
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
      setThreads(body.threads as AskThread[]); setTurns(detail.turns); setQuestion(""); nearBottom.current = true;
      window.history.pushState(null, "", `/ask?thread=${detail.thread.id}`);
      setBusy(false);
      await advance(turn.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("Request failed.")); setBusy(false); }
  }

  const mentionQuery = /^@([\w-]*)$/.exec(question)?.[1].toLowerCase();
  const showAgentMention = !mentionDismissed && mentionQuery !== undefined && "ba".startsWith(mentionQuery);

  function chooseAgent() {
    setQuestion("@BA ");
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

  return <div className="grid h-[calc(100dvh-3.5rem)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-card lg:grid-cols-[230px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
    <aside className="min-w-0 overflow-hidden border-b border-border bg-muted/25 p-3 lg:border-b-0 lg:border-r">
      <div className="flex gap-2">
        <button type="button" onClick={newChat} className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-border bg-card px-3 text-left text-sm font-medium hover:bg-muted"><Plus className="h-4 w-4" />{t("New conversation")}</button>
        <button type="button" onClick={() => setShowThreads(value => !value)} aria-expanded={showThreads} aria-controls="ask-thread-list" aria-label={t(showThreads ? "Hide conversations" : "Show conversations")} className="inline-flex size-11 items-center justify-center rounded-xl border border-border bg-card lg:hidden">{showThreads ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}</button>
      </div>
      <div id="ask-thread-list" className={showThreads ? "min-w-0" : "hidden min-w-0 lg:block"}>
        <p className="mt-5 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t("Recent conversations")}</p>
        <nav className="mt-2 max-h-40 space-y-1 overflow-auto lg:max-h-[58vh]" aria-label={t("Recent conversations")}>
          {threads.map(thread => <button key={thread.id} type="button" onClick={() => void openThread(thread.id)} aria-current={selected === thread.id ? "page" : undefined} className={`block min-h-10 max-w-full w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-muted ${selected === thread.id ? "bg-primary/10 font-medium text-primary" : "text-foreground"}`} title={thread.title}>{thread.title}</button>)}
          {!threads.length && <p className="px-3 py-3 text-xs text-muted-foreground">{t("No conversations yet")}</p>}
        </nav>
      </div>
    </aside>
    <section className="flex min-h-0 min-w-0 flex-col">
      <div ref={messages} onScroll={event => { const pane = event.currentTarget; nearBottom.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 120; }} className="min-h-0 flex-1 space-y-8 overflow-y-auto px-4 py-6 sm:px-8">
        {!turns.length && <div className="flex min-h-[300px] flex-col items-center justify-center text-center"><div className="rounded-2xl bg-primary/10 p-3 text-primary"><Sparkles className="h-7 w-7" /></div><h2 className="mt-5 text-xl font-semibold">{t("Ask anything")}</h2><p className="mt-2 max-w-md text-sm text-muted-foreground">{t("Ask general questions or about your Workspace. The answer shows which information it used.")}</p></div>}
        {turns.map(turn => <div key={turn.id} className="mx-auto max-w-3xl space-y-5">
          <div className="flex justify-end"><div className="min-w-0 w-fit max-w-[92%] rounded-2xl bg-muted px-4 py-3 text-sm sm:max-w-[85%] [overflow-wrap:anywhere]">
            <div className="whitespace-pre-wrap">{renderQuestion(turn)}</div>
          </div></div>
          <div className="min-w-0 space-y-3">
            <div className="flex items-center gap-2 text-sm"><AskAgentIdentity agentRef={turn.agent_ref} currentBaAgentRef={baAgentRef} /></div>
            <div className="min-w-0 pl-0 sm:pl-10">
              {turn.status === "pending" || turn.status === "composing" ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{t(turn.agent_capability === "impact" ? "BA is analyzing requirement impact." : turn.agent_ref ? "BA Agent is reviewing the requirement." : turn.resolved_route === "general" ? "Asking the model…" : turn.status === "pending" ? "Searching saved knowledge…" : "Composing an evidence-grounded answer…")}</p> : turn.status === "failed" ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive"><AlertCircle className="size-4" aria-hidden="true" />{t(turn.error)}<button type="button" onClick={() => void retry(turn.id)} className="rounded text-primary underline">{t("Retry")}</button></div> : <div className="prose prose-sm max-w-none overflow-x-auto dark:prose-invert"><Markdown content={turn.answer} /></div>}
              {turn.status === "completed" && turn.citations.length > 0 && <div className="mt-4 rounded-xl border border-border bg-muted/20 p-3"><p className="text-xs font-semibold">{t("Sources")} · {turn.citations.length}</p><ol className="mt-2 space-y-1">{turn.citations.slice(0, 3).map((citation, index) => <li key={`${turn.id}-${index}`} className="truncate text-xs"><Link href={citation.url} title={citation.title} className="font-medium text-primary hover:underline">[{index + 1}] {citation.title}</Link></li>)}</ol>{turn.citations.length > 3 && <details className="mt-2"><summary className="cursor-pointer text-xs text-primary">{t("Show all sources")}</summary><ol className="mt-2 space-y-2" start={4}>{turn.citations.slice(3).map((citation, index) => <li key={`${turn.id}-${index + 3}`} className="text-xs"><Link href={citation.url} className="font-medium text-primary hover:underline">[{index + 4}] {citation.title}</Link><p className="mt-0.5 line-clamp-2 text-muted-foreground">{citation.summary}</p></li>)}</ol></details>}</div>}
              <p className="mt-4 text-[11px] text-muted-foreground">{turn.agent_ref ? t("Specialist Agent") : turn.resolved_route ? t(turn.resolved_route === "general" ? "General knowledge" : turn.resolved_route === "mixed" ? "General knowledge and Workspace" : "Workspace evidence") : turn.status === "completed" ? t(turn.route_reason === "ambiguous_reference" ? "Clarification needed" : "Model unavailable") : t("Choosing answer route…")}{turn.status === "completed" && ` · ${turn.mode === "llm" ? t("Answered with {model}", { model: turn.model ?? "" }) : t(turn.agent_capability === "impact" ? "Local BA impact inventory" : turn.agent_ref ? "Local requirement review" : "Local evidence response")}`}{` · ${t(turn.model_status === "succeeded" ? "Model call succeeded" : turn.model_status === "failed" ? "Model call failed" : "Model not called")}`}{turn.resolved_route === "general" && turn.status === "completed" && ` · ${t("Model knowledge; no Workspace sources or live verification")}`}</p>
              <div className="mt-3 flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-border/70 pt-3 text-xs">
                <details className="group"><summary className="cursor-pointer text-muted-foreground hover:text-foreground">{t("Execution trail")} · {turn.status === "completed" ? t("Complete") : turn.status === "failed" ? t("Failed") : t("In progress")} · {turn.events.length} <ChevronDown className="inline size-3 transition-transform group-open:rotate-180" /></summary><ol className="mt-3 space-y-2 border-l border-border pl-4 text-xs text-muted-foreground">{turn.events.map(item => <li key={item.id} className="relative before:absolute before:-left-[21px] before:top-1 before:size-2 before:rounded-full before:bg-primary"><span className="font-medium text-foreground">{t(item.stage)}</span> · {eventDescription(item)}</li>)}</ol></details>
                <Link href={`/runs/ask/${turn.id}`} className="text-primary hover:underline">{locale === "zh-CN" ? "查看运行详情" : "View run details"}</Link>
              </div>
            </div>
          </div>
        </div>)}
      </div>
      {error && <div className="px-5"><Alert tone="red">{error}</Alert></div>}
      <form onSubmit={submit} className="border-t border-border bg-card p-4 sm:px-8">
        {showAgentMention && <div id="ask-agent-options" role="listbox" aria-label={t("Mention an Agent")} className="mx-auto mb-2 max-w-3xl rounded-xl border border-border bg-background p-1 shadow-sm"><button id="ask-agent-option" type="button" role="option" aria-selected="true" onClick={chooseAgent} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-muted"><AskAgentIdentity agentRef={baAgentRef} currentBaAgentRef={baAgentRef} compact /><span className="text-xs text-muted-foreground">{t("Analyze requirement traceability or impact scope")}</span></button></div>}
        <div className="mx-auto max-w-3xl rounded-2xl border border-border bg-background px-4 py-3 shadow-sm focus-within:border-primary">
          <div className="flex items-end gap-2"><textarea ref={composer} value={question} onChange={event => { setQuestion(event.target.value); setMentionDismissed(false); }} onKeyDown={event => { if (event.nativeEvent.isComposing) return; if (showAgentMention && event.key === "Escape") { event.preventDefault(); setMentionDismissed(true); return; } if (showAgentMention && (event.key === "Enter" || event.key === "ArrowDown")) { event.preventDefault(); chooseAgent(); return; } if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} rows={1} maxLength={2000} placeholder={t("Ask a general or Workspace question…")} aria-label={t("Question")} role="combobox" aria-autocomplete="list" aria-expanded={showAgentMention} aria-controls={showAgentMention ? "ask-agent-options" : undefined} aria-activedescendant={showAgentMention ? "ask-agent-option" : undefined} className="max-h-40 min-h-10 w-full resize-none bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground" /><button type="submit" disabled={busy || !question.trim()} aria-label={t("Send question")} className="mb-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"><Send className="size-4" /></button></div>
        </div>
        <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-muted-foreground">{t("Type @ to choose an Agent.")} {t(/^@BA\b/i.test(question) ? "Describe the feature or change in your own words; add details when available." : modelConfigured ? "Saved evidence and recent conversation will be sent to the configured model; original files are not reparsed." : "Only saved Workspace evidence is searched; original files are not reparsed during questions.")}</p>
      </form>
    </section>
  </div>;
}
