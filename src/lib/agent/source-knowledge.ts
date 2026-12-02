import { Annotation, Command, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import { z } from "zod";
import { all, get, run, tx } from "@/lib/db/client";
import { chatCompletion, isLlmConfigured, tryParseJson } from "@/lib/llm";
import { getSource, getSourceVersion, getSourceFile } from "@/lib/source-import";
import { getCurrentProcessing, type SourceChunk } from "@/lib/source-processing";
import { currentWorkspaceId } from "@/lib/workspace";
import { checkpointSaver, recordNode, workflowThread } from "@/lib/agent/workflow-runtime";

type Model = (prompt: string) => Promise<string>;
const candidateSchema = z.object({ fact: z.string().min(3).max(500), line: z.number().int().positive(), quote: z.string().min(2).max(1000) });
const extractionSchema = z.object({ candidates: z.array(candidateSchema).max(5) });
const reviewSchema = z.object({ decisions: z.array(z.object({ index: z.number().int().nonnegative(), supported: z.boolean(), conflict: z.boolean() })).max(5) });
const BUILD_GOAL = "Build source knowledge with LangGraph";
type Candidate = z.infer<typeof candidateSchema>;
const ChunkState = Annotation.Root({ runId: Annotation<number>(), chunkId: Annotation<number>(), candidates: Annotation<Candidate[]>(), verified: Annotation<number>() });
const ReviewState = Annotation.Root({ runId: Annotation<number>(), approvedIds: Annotation<number[]>() });

export interface SourceBuildRun {
  id: number;
  project_id: number;
  source_version_id: number;
  processing_run_id: number;
  status: "running" | "completed" | "failed";
  review_state: "none" | "awaiting" | "published";
  processed_chunks: number;
  total_chunks: number;
  error: string;
  created_at: string;
  finished_at: string | null;
}

export interface SourceBuildEvent {
  id: number;
  stage: string;
  source_chunk_id: number | null;
  detail: string;
  created_at: string;
}

export interface SourceKnowledgeFact {
  id: number;
  fact: string;
  quote: string;
  line_number: number;
  status: "published" | "rejected";
  reason: string;
  source_file_id: number;
  source_version_id: number;
  relative_path: string;
}
export interface KnowledgeCandidate {
  id: number; fact: string; quote: string; line_number: number; verification: "supported" | "rejected";
  review: "pending" | "approved" | "rejected"; reason: string; source_file_id: number; source_version_id: number; relative_path: string;
}

function parse<T>(value: string, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(tryParseJson<unknown>(value));
  if (!parsed.success) throw new Error("Model returned an invalid structured result.");
  return parsed.data;
}

async function configuredModel(prompt: string): Promise<string> {
  const response = await chatCompletion([{ role: "user", content: prompt }], { temperature: 0, maxTokens: 1200, timeoutMs: 30000 });
  if (!response.ok) throw new Error(response.error);
  return response.content;
}

function event(runId: number, stage: string, detail: string, chunkId: number | null = null): void {
  run("INSERT INTO agent_run_events (project_id,run_id,stage,source_chunk_id,detail,created_at) VALUES (?,?,?,?,?,?)", currentWorkspaceId(), runId, stage, chunkId, detail, new Date().toISOString());
}

function getBuild(runId: number): SourceBuildRun | undefined {
  return get<SourceBuildRun>("SELECT * FROM agent_runs WHERE id=? AND goal=? AND source_version_id IS NOT NULL", runId, BUILD_GOAL);
}
export function getSourceBuild(runId: number): SourceBuildRun | undefined { return getBuild(runId); }

export function getCurrentSourceBuild(sourceId: number): SourceBuildRun | undefined {
  return get<SourceBuildRun>(`SELECT r.* FROM agent_runs r
    JOIN source_versions v ON v.id=r.source_version_id
    JOIN sources s ON s.id=v.source_id
    WHERE s.id=? AND s.current_version_id=v.id AND v.current_processing_run_id=r.processing_run_id
      AND r.goal=? ORDER BY r.id DESC LIMIT 1`, sourceId, BUILD_GOAL);
}

export function listSourceBuildEvents(runId: number): SourceBuildEvent[] {
  return all<SourceBuildEvent>("SELECT id,stage,source_chunk_id,detail,created_at FROM agent_run_events WHERE run_id=? ORDER BY id DESC LIMIT 20", runId).reverse();
}

export function listSourceKnowledgeFacts(runId: number): SourceKnowledgeFact[] {
  return all<SourceKnowledgeFact>(`SELECT k.id,k.fact,k.quote,k.line_number,k.status,k.reason,k.source_file_id,k.source_version_id,f.relative_path
    FROM knowledge_facts k JOIN source_files f ON f.id=k.source_file_id
    WHERE k.run_id=? ORDER BY k.id DESC LIMIT 100`, runId);
}
export function listKnowledgeCandidates(runId: number): KnowledgeCandidate[] {
  return all<KnowledgeCandidate>(`SELECT c.id,c.fact,c.quote,c.line_number,c.verification,c.review,c.reason,c.source_file_id,c.source_version_id,f.relative_path
    FROM knowledge_candidates c JOIN source_files f ON f.id=c.source_file_id WHERE c.run_id=? ORDER BY c.id LIMIT 1000`, runId);
}

export function startSourceKnowledge(sourceId: number, userId: number, model: Model = configuredModel): SourceBuildRun {
  if (model === configuredModel && !isLlmConfigured()) throw new Error("Configure a model before building knowledge.");
  const source = getSource(sourceId);
  const version = source?.current_version_id ? getSourceVersion(sourceId, source.current_version_id) : undefined;
  const processing = version ? getCurrentProcessing(version.id) : undefined;
  if (!source || !version || !processing || version.status !== "ready") throw new Error("Current source processing is not ready.");
  if (!processing.chunk_count) throw new Error("This source has no parsed text chunks.");
  const existing = getCurrentSourceBuild(sourceId);
  if (existing?.status === "running" || existing?.status === "completed") return existing;
  if (existing?.status === "failed") {
    run("UPDATE agent_runs SET status='running',error='',review_state='none' WHERE id=?", existing.id);
    event(existing.id, "resume", `Resumed at chunk ${existing.processed_chunks + 1} of ${existing.total_chunks}.`);
    return getBuild(existing.id)!;
  }
  const now = new Date().toISOString();
  const fileIds = all<{ id: number }>("SELECT id FROM source_files WHERE version_id=? AND parse_status='ready' ORDER BY id", version.id).map(item => item.id);
  const runId = tx(() => {
    const id = run(`INSERT INTO agent_runs
      (project_id,goal,input_file_ids,status,created_by,created_at,source_version_id,processing_run_id,total_chunks)
      VALUES (?,?,?,'running',?,?,?,?,?)`, currentWorkspaceId(), BUILD_GOAL, JSON.stringify(fileIds), userId, now, version.id, processing.id, processing.chunk_count).lastInsertRowid;
    event(id, "start", `Started source v${version.number}: ${processing.parsed_files} text files, ${processing.chunk_count} chunks; ${processing.unsupported_files} original-only files.`);
    return id;
  });
  return getBuild(runId)!;
}

function currentChunk(build: SourceBuildRun): SourceChunk | undefined {
  return get<SourceChunk>("SELECT * FROM source_chunks WHERE processing_run_id=? ORDER BY id LIMIT 1 OFFSET ?", build.processing_run_id, build.processed_chunks);
}

function assertCurrent(build: SourceBuildRun): void {
  const version = get<{ source_id: number }>("SELECT source_id FROM source_versions WHERE id=? AND current_processing_run_id=?", build.source_version_id, build.processing_run_id);
  const source = version ? getSource(version.source_id) : undefined;
  if (!source || source.current_version_id !== build.source_version_id) throw new Error("Source version changed. Start a new knowledge build.");
}

function chunkGraph(model: Model, saver: ReturnType<typeof checkpointSaver>) {
  return new StateGraph(ChunkState)
    .addNode("read", state => {
      const build = getBuild(state.runId);
      const chunk = get<SourceChunk>("SELECT * FROM source_chunks WHERE id=?", state.chunkId);
      const file = chunk && getSourceFile(chunk.source_file_id);
      if (!build || !chunk || !file || chunk.processing_run_id !== build.processing_run_id || file.version_id !== build.source_version_id || file.content_text?.slice(chunk.start_offset, chunk.end_offset) !== chunk.content_text) throw new Error("Indexed chunk no longer matches the source snapshot.");
      assertCurrent(build);
      recordNode("source", build.id, "read", { sourceVersionId: build.source_version_id, chunkId: chunk.id }, "", { path: file.relative_path, lineRange: [chunk.start_line, chunk.end_line], text: chunk.content_text });
      event(build.id, "read", `${file.relative_path}: lines ${chunk.start_line}–${chunk.end_line}`, chunk.id);
      return {};
    })
    .addNode("extract", async state => {
      const chunk = get<SourceChunk>("SELECT * FROM source_chunks WHERE id=?", state.chunkId)!;
      const file = getSourceFile(chunk.source_file_id)!;
      const lines = chunk.content_text.split("\n").map((line, index) => `${chunk.start_line + index}: ${line}`).join("\n");
      const prompt = `Extract up to 5 facts directly supported by a SINGLE COMPLETE source line. Return JSON only: {"candidates":[{"fact":"...","line":number,"quote":"exact full source line"}]}. Return an empty array if none. Never invent facts. Source path: ${file.relative_path}. Numbered chunk:\n${lines}`;
      const output = await model(prompt);
      const candidates = parse(output, extractionSchema).candidates;
      recordNode("source", state.runId, "extract", { chunkId: chunk.id, prompt }, output, { candidates });
      event(state.runId, "extract", `${candidates.length} candidates.`, chunk.id);
      return { candidates };
    })
    .addNode("verify", async state => {
      const build = getBuild(state.runId)!;
      const chunk = get<SourceChunk>("SELECT * FROM source_chunks WHERE id=?", state.chunkId)!;
      const file = getSourceFile(chunk.source_file_id)!;
      assertCurrent(build);
      const existingFacts = all<{ fact: string }>(`SELECT k.fact FROM knowledge_facts k JOIN agent_runs r ON r.id=k.run_id
        WHERE k.status='published' AND r.review_state='published' AND r.source_version_id=? ORDER BY k.id DESC LIMIT 20`, build.source_version_id).map(item => item.fact);
      const prompt = `Check whether each FACT is directly supported by its quoted line, and whether it conflicts with another candidate or existing fact. Return JSON only: {"decisions":[{"index":0,"supported":true,"conflict":false}]}. Include every index once. Candidates: ${JSON.stringify(state.candidates.map((item, index) => ({ index, ...item })))}. Existing facts: ${JSON.stringify(existingFacts)}`;
      const output = state.candidates.length ? await model(prompt) : '{"decisions":[]}';
      const decisions = parse(output, reviewSchema).decisions;
      const checked = state.candidates.map((candidate, index) => {
        const exact = candidate.line >= chunk.start_line && candidate.line <= chunk.end_line && file.content_text?.split("\n")[candidate.line - 1] === candidate.quote && chunk.content_text.includes(candidate.quote);
        const support = decisions.filter(item => item.index === index);
        const valid = !!exact && support.length === 1 && support[0].supported && !support[0].conflict;
        const reason = valid ? "" : !exact ? "Original line does not match indexed source." : support[0]?.conflict ? "Possible conflict with existing knowledge." : "Fact was not supported by its quote.";
        return { candidate, valid, reason };
      });
      tx(() => {
        const advanced = run("UPDATE agent_runs SET processed_chunks=processed_chunks+1 WHERE id=? AND status='running' AND processed_chunks=?", build.id, build.processed_chunks);
        if (!advanced.changes) return;
        checked.forEach((item, index) => run(`INSERT INTO knowledge_candidates(project_id,run_id,source_chunk_id,candidate_index,fact,quote,line_number,source_file_id,source_version_id,verification,review,reason,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, currentWorkspaceId(), build.id, chunk.id, index, item.candidate.fact, item.candidate.quote, item.candidate.line, file.id, build.source_version_id, item.valid ? "supported" : "rejected", item.valid ? "pending" : "rejected", item.reason, new Date().toISOString()));
        recordNode("source", build.id, "verify", { chunkId: chunk.id, candidates: state.candidates, existingFacts }, output, { checked });
        event(build.id, "verify", `${checked.filter(item => item.valid).length} awaiting review; ${checked.filter(item => !item.valid).length} rejected.`, chunk.id);
      });
      return { verified: checked.filter(item => item.valid).length };
    })
    .addEdge(START, "read").addEdge("read", "extract").addEdge("extract", "verify").addEdge("verify", END)
    .compile({ checkpointer: saver });
}

function reviewGraph(saver: ReturnType<typeof checkpointSaver>) {
  return new StateGraph(ReviewState)
    .addNode("await_confirmation", state => {
      const build = getBuild(state.runId);
      if (!build || build.review_state !== "awaiting") throw new Error("Knowledge run is not awaiting review.");
      if (!get<{ id: number }>("SELECT id FROM workflow_node_events WHERE workflow='source' AND run_id=? AND node='await_confirmation' LIMIT 1", build.id))
        recordNode("source", build.id, "await_confirmation", { runId: build.id }, "", { status: "waiting", candidates: listKnowledgeCandidates(build.id).length });
      const approvedIds = interrupt({ runId: build.id, action: "Review and publish selected candidates" }) as number[];
      recordNode("source", build.id, "review_decision", { runId: build.id }, "", { approvedIds });
      return { approvedIds };
    })
    .addNode("publish", state => {
      const build = getBuild(state.runId)!;
      assertCurrent(build);
      const supported = listKnowledgeCandidates(build.id).filter(item => item.verification === "supported");
      const selected = new Set(state.approvedIds);
      if ([...selected].some(id => !supported.some(item => item.id === id))) throw new Error("Invalid candidate selection.");
      tx(() => {
        if (!run("UPDATE agent_runs SET review_state='published',status='completed',finished_at=? WHERE id=? AND review_state='awaiting'", new Date().toISOString(), build.id).changes) throw new Error("Knowledge run already published.");
        for (const item of supported) {
          const approved = selected.has(item.id);
          run("UPDATE knowledge_candidates SET review=?,reason=? WHERE id=?", approved ? "approved" : "rejected", approved ? "" : "Rejected by reviewer.", item.id);
          if (approved) {
            const factId = run(`INSERT INTO knowledge_facts(project_id,run_id,fact,source_file_id,source_version_id,line_number,quote,status,created_at)
              VALUES (?,?,?,?,?,?,?,'published',?)`, currentWorkspaceId(), build.id, item.fact, item.source_file_id, item.source_version_id, item.line_number, item.quote, new Date().toISOString()).lastInsertRowid;
            run("UPDATE knowledge_candidates SET published_fact_id=? WHERE id=?", factId, item.id);
          }
        }
        recordNode("source", build.id, "publish", { approvedIds: [...selected] }, "", { published: selected.size, rejected: supported.length - selected.size });
        event(build.id, "publish", `${selected.size} facts published; ${supported.length - selected.size} declined.`);
      });
      return {};
    })
    .addEdge(START, "await_confirmation").addEdge("await_confirmation", "publish").addEdge("publish", END)
    .compile({ checkpointer: saver });
}

async function awaitReview(runId: number): Promise<void> {
  const changed = run("UPDATE agent_runs SET review_state='awaiting' WHERE id=? AND status='running' AND processed_chunks=total_chunks AND review_state='none'", runId);
  if (!changed.changes) return;
  event(runId, "await_confirmation", "All chunks checked. Review candidates before publication.");
  const saver = checkpointSaver();
  try { await reviewGraph(saver).invoke({ runId, approvedIds: [] }, { configurable: { thread_id: workflowThread("source", runId, ":review") } }); }
  finally { saver.db.close(); }
}

/** One saved chunk per request; each bounded unit executes LangGraph nodes. */
export async function stepSourceKnowledge(runId: number, model: Model = configuredModel): Promise<SourceBuildRun> {
  const build = getBuild(runId);
  if (!build) throw new Error("Knowledge run not found.");
  if (build.status !== "running" || build.review_state === "awaiting") return build;
  if (model === configuredModel && !isLlmConfigured()) throw new Error("Configure a model before building knowledge.");
  try {
    assertCurrent(build);
    const chunk = currentChunk(build);
    if (chunk) {
      const saver = checkpointSaver();
      try { await chunkGraph(model, saver).invoke({ runId, chunkId: chunk.id, candidates: [], verified: 0 }, { configurable: { thread_id: workflowThread("source", runId, `:chunk:${chunk.id}`) } }); }
      finally { saver.db.close(); }
    }
    if (getBuild(runId)?.processed_chunks === build.total_chunks) await awaitReview(runId);
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Model processing failed.";
    run("UPDATE agent_runs SET status='failed',error=? WHERE id=? AND status='running'", message, runId);
    event(runId, "failed", message);
  }
  return getBuild(runId)!;
}

export async function publishSourceKnowledge(runId: number, approvedIds: number[]): Promise<SourceBuildRun> {
  const build = getBuild(runId);
  if (!build || build.status !== "running" || build.review_state !== "awaiting") throw new Error("Knowledge run is not awaiting review.");
  if (approvedIds.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(approvedIds).size !== approvedIds.length) throw new Error("Invalid candidate selection.");
  const supported = new Set(listKnowledgeCandidates(runId).filter(item => item.verification === "supported").map(item => item.id));
  if (approvedIds.some(id => !supported.has(id))) throw new Error("Invalid candidate selection.");
  assertCurrent(build);
  const saver = checkpointSaver();
  try {
    const graph = reviewGraph(saver);
    const config = { configurable: { thread_id: workflowThread("source", runId, ":review") } };
    if (!await saver.getTuple(config)) await graph.invoke({ runId, approvedIds: [] }, config);
    await graph.invoke(new Command({ resume: approvedIds }), config);
  }
  finally { saver.db.close(); }
  return getBuild(runId)!;
}
