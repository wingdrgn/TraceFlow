/** Disposable source processing and whole-source knowledge verification. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "traceflow-processing-"));
process.env.DB_PATH = path.join(root, "app.db");
process.env.TRACEFLOW_STORAGE_ROOT = path.join(root, "originals");
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";
let sessionToken = null;
let workspaceToken = null;
const originalLoad = Module._load;
Module._load = function(id, parent, isMain) {
  if (id === "next/headers") return { cookies: async () => ({
    get(name) { return name === "poc_workflow_session" ? (sessionToken ? { value: sessionToken } : undefined) : name === "traceflow_workspace" ? (workspaceToken ? { value: workspaceToken } : undefined) : undefined; },
    set(name, value) { if (name === "traceflow_workspace") workspaceToken = value; else sessionToken = value; },
  }) };
  return originalLoad.call(this, id, parent, isMain);
};
require("tsx/cjs");
const db = require("../src/lib/db/client.ts");
const session = require("../src/lib/session.ts");
const auth = require("../src/lib/auth.ts");
const workspace = require("../src/lib/workspace.ts");
const source = require("../src/lib/source-import.ts");
const processing = require("../src/lib/source-processing.ts");
const knowledge = require("../src/lib/agent/source-knowledge.ts");
const ask = require("../src/lib/ask-conversation.ts");
const workflow = require("../src/lib/agent/workflow-runtime.ts");
const chunks = require("../src/lib/source-chunks.ts");
global.React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const runPage = require("../src/app/(app)/runs/[kind]/[id]/page.tsx").default;

async function main() {
  db.getDb();
  const user = db.get("SELECT * FROM users WHERE role='pm' AND active=1 LIMIT 1");
  sessionToken = await session.signSession({ sub: String(user.id), email: user.email, name: user.name, role: user.role });
  await auth.getCurrentUser();
  const imported = await source.importSource({ name: "Processing sample", kind: "folder", userId: user.id, files: [
    { relativePath: "project/order.md", bytes: Buffer.from("订单服务负责创建订单。\n创建订单前必须校验库存。") },
    { relativePath: "project/stock.md", bytes: Buffer.from("库存服务管理库存。\n库存不足时拒绝创建订单。") },
    { relativePath: "project/notes.txt", bytes: Buffer.from("用户可以查看订单。") },
    { relativePath: "project/logo.png", bytes: Buffer.from([0, 1, 2]) },
  ] });
  const version = source.getSourceVersion(imported.sourceId, imported.versionId);
  const prepared = processing.getCurrentProcessing(version.id);
  assert.deepEqual([prepared.total_files, prepared.parsed_files, prepared.unsupported_files, prepared.chunk_count], [4, 3, 1, 3]);
  const indexed = processing.listProcessingChunks(prepared.id);
  const files = source.listSourceFiles(version.id);
  for (const chunk of indexed) {
    const file = files.find(item => item.id === chunk.source_file_id);
    assert.equal(file.content_text.slice(chunk.start_offset, chunk.end_offset), chunk.content_text);
    assert.ok(chunk.start_line <= chunk.end_line);
  }
  assert.equal(chunks.splitSourceText("x".repeat(4500)).length, 2);
  const duplicate = await source.importSource({ name: "Processing sample", kind: "folder", sourceId: imported.sourceId, userId: user.id, files: [
    { relativePath: "project/order.md", bytes: Buffer.from("订单服务负责创建订单。\n创建订单前必须校验库存。") },
    { relativePath: "project/stock.md", bytes: Buffer.from("库存服务管理库存。\n库存不足时拒绝创建订单。") },
    { relativePath: "project/notes.txt", bytes: Buffer.from("用户可以查看订单。") },
    { relativePath: "project/logo.png", bytes: Buffer.from([0, 1, 2]) },
  ] });
  assert.equal(duplicate.duplicate, true);
  assert.equal(db.get("SELECT COUNT(*) AS c FROM source_processing_runs").c, 1);

  const model = async prompt => {
    if (prompt.startsWith("Check whether")) return JSON.stringify({ decisions: [{ index: 0, supported: true, conflict: false }] });
    if (prompt.includes("project/order.md")) return JSON.stringify({ candidates: [{ fact: "创建订单前必须校验库存", line: 2, quote: "创建订单前必须校验库存。" }] });
    if (prompt.includes("project/stock.md")) return JSON.stringify({ candidates: [{ fact: "没有根据的库存结论", line: 2, quote: "虚构引用" }] });
    return JSON.stringify({ candidates: [] });
  };
  let build = knowledge.startSourceKnowledge(imported.sourceId, user.id, model);
  assert.equal(build.total_chunks, 3);
  const runId = build.id;
  let failOnce = true;
  const flaky = async prompt => {
    if (failOnce) { failOnce = false; throw new Error("Transient model error"); }
    return model(prompt);
  };
  build = await knowledge.stepSourceKnowledge(runId, flaky);
  assert.equal(build.status, "failed");
  assert.equal(build.processed_chunks, 0);
  build = knowledge.startSourceKnowledge(imported.sourceId, user.id, model);
  assert.equal(build.id, runId);
  build = await knowledge.stepSourceKnowledge(runId, model);
  assert.equal(build.processed_chunks, 1);
  while (build.status === "running" && build.review_state !== "awaiting") build = await knowledge.stepSourceKnowledge(runId, model);
  assert.equal(build.review_state, "awaiting");
  assert.equal(knowledge.listSourceKnowledgeFacts(runId).length, 0, "Candidates must not be published before review");
  const before = ask.startAskTurn("创建订单前必须校验库存吗？", user.id, undefined, "workspace");
  await ask.stepAskTurn(before.id, user.id, "zh-CN");
  assert.equal(JSON.parse(workflow.listWorkflowNodes("ask", before.id).find(item => item.node === "retrieve_workspace").tool_result_json).refs.some(item => item.origin === "published_knowledge"), false);
  const candidates = knowledge.listKnowledgeCandidates(runId);
  assert.equal(candidates.filter(item => item.verification === "supported").length, 1);
  assert.equal(candidates.filter(item => item.verification === "rejected").length, 1);
  fs.rmSync(path.join(root, "agent-checkpoints.db"), { force: true });
  await assert.rejects(() => knowledge.publishSourceKnowledge(runId, [999999]), /Invalid candidate selection/);
  assert.equal(knowledge.getSourceBuild(runId).review_state, "awaiting");
  build = await knowledge.publishSourceKnowledge(runId, candidates.filter(item => item.verification === "supported").map(item => item.id));
  assert.equal(build.status, "completed");
  assert.equal(build.processed_chunks, 3);
  const facts = knowledge.listSourceKnowledgeFacts(runId);
  assert.equal(facts.filter(item => item.status === "published").length, 1);
  assert.equal(facts.filter(item => item.status === "rejected").length, 0);
  const after = ask.startAskTurn("创建订单前必须校验库存吗？", user.id, undefined, "workspace");
  await ask.stepAskTurn(after.id, user.id, "zh-CN");
  const completedAsk = await ask.stepAskTurn(after.id, user.id, "zh-CN");
  assert.equal(completedAsk.status, "completed");
  assert.ok(JSON.parse(workflow.listWorkflowNodes("ask", after.id).find(item => item.node === "retrieve_workspace").tool_result_json).refs.some(item => item.origin === "published_knowledge"));
  assert.ok(workflow.listWorkflowNodes("source", runId).some(item => item.node === "publish"));
  assert.ok(workflow.listWorkflowNodes("ask", after.id).some(item => item.node === "compose_grounded"));
  const buildMarkup = renderToStaticMarkup(await runPage({ params: Promise.resolve({ kind: "source", id: String(runId) }) }));
  assert.match(buildMarkup, /await_confirmation/);
  assert.match(buildMarkup, /publish/);
  const askMarkup = renderToStaticMarkup(await runPage({ params: Promise.resolve({ kind: "ask", id: String(after.id) }) }));
  assert.match(askMarkup, /lock_evidence/);
  assert.ok(completedAsk.citations.some(item => item.url.endsWith("#L2")));
  assert.ok(knowledge.listSourceBuildEvents(runId).some(item => item.stage === "resume"));
  assert.equal(knowledge.startSourceKnowledge(imported.sourceId, user.id, model).id, runId);

  db.run("UPDATE source_versions SET current_processing_run_id=NULL WHERE id=?", version.id);
  db.closeDb();
  const restored = processing.getCurrentProcessing(version.id);
  assert.ok(restored && restored.id !== prepared.id, "Existing source text must be backfilled on opening a database");
  const otherId = db.getDb().prepare("INSERT INTO projects (key,name,created_at) VALUES ('OTHER','Other',?)").run(new Date().toISOString()).lastInsertRowid;
  db.getDb().prepare("INSERT INTO workspace_members (project_id,user_id,role,created_at) VALUES (?,?,'manager',?)").run(otherId, user.id, new Date().toISOString());
  await workspace.setWorkspaceSelection(user.id, Number(otherId));
  await auth.getCurrentUser();
  assert.equal(processing.getCurrentProcessing(version.id), undefined);
  assert.equal(processing.listProcessingChunks(restored.id).length, 0);
  assert.equal(knowledge.getCurrentSourceBuild(imported.sourceId), undefined);
  assert.equal(workflow.listWorkflowNodes("source", runId).length, 0);
  await assert.rejects(() => runPage({ params: Promise.resolve({ kind: "source", id: String(runId) }) }), /NEXT_HTTP_ERROR_FALLBACK;404/);
  assert.throws(() => knowledge.startSourceKnowledge(imported.sourceId, user.id, model), /not ready/i);
  console.log("PASS: all-file chunks, duplicate, semantic build, exact citation, resume, backfill, Workspace isolation.");
}

main().finally(() => { db.closeDb(); fs.rmSync(root, { recursive: true, force: true }); }).catch(error => { console.error(error); process.exitCode = 1; });
