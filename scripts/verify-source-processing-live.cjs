/** Live semantic source build using only synthetic files and disposable storage. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

if (!process.env.DEEPSEEK_API_KEY && !process.env.OPENAI_API_KEY) throw new Error("Configure a compatible model key first.");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "traceflow-processing-live-"));
process.env.DB_PATH = path.join(root, "app.db");
process.env.TRACEFLOW_STORAGE_ROOT = path.join(root, "originals");
let sessionToken = null;
const originalLoad = Module._load;
Module._load = function(id, parent, isMain) {
  if (id === "next/headers") return { cookies: async () => ({ get(name) { return name === "poc_workflow_session" && sessionToken ? { value: sessionToken } : undefined; } }) };
  return originalLoad.call(this, id, parent, isMain);
};
require("tsx/cjs");
const db = require("../src/lib/db/client.ts");
const session = require("../src/lib/session.ts");
const auth = require("../src/lib/auth.ts");
const source = require("../src/lib/source-import.ts");
const processing = require("../src/lib/source-processing.ts");
const knowledge = require("../src/lib/agent/source-knowledge.ts");
const ask = require("../src/lib/ask-conversation.ts");
const workflow = require("../src/lib/agent/workflow-runtime.ts");

async function main() {
  db.getDb();
  const user = db.get("SELECT * FROM users WHERE role='pm' AND active=1 LIMIT 1");
  sessionToken = await session.signSession({ sub: String(user.id), email: user.email, name: user.name, role: user.role });
  await auth.getCurrentUser();
  const imported = await source.importSource({ name: "Synthetic source build", kind: "folder", userId: user.id, files: [
    { relativePath: "demo/order.md", bytes: Buffer.from("订单服务负责创建订单。\n创建订单前必须校验库存。") },
    { relativePath: "demo/stock.md", bytes: Buffer.from("库存服务管理库存。\n库存不足时拒绝创建订单。") },
    { relativePath: "demo/note.txt", bytes: Buffer.from("订单创建成功后发送事件。") },
  ] });
  const prepared = processing.getCurrentProcessing(imported.versionId);
  assert.equal(prepared.chunk_count, 3);
  let build = knowledge.startSourceKnowledge(imported.sourceId, user.id);
  while (build.status === "running" && build.review_state !== "awaiting") build = await knowledge.stepSourceKnowledge(build.id);
  assert.equal(build.review_state, "awaiting", build.error);
  const candidates = knowledge.listKnowledgeCandidates(build.id);
  build = await knowledge.publishSourceKnowledge(build.id, candidates.filter(item => item.verification === "supported").map(item => item.id));
  assert.equal(build.status, "completed", build.error);
  assert.equal(build.processed_chunks, 3);
  const facts = knowledge.listSourceKnowledgeFacts(build.id);
  const published = facts.filter(item => item.status === "published");
  assert.ok(published.length > 0, "Model did not produce any supported facts");
  const question = ask.startAskTurn("创建订单前需要校验什么？", user.id);
  await ask.stepAskTurn(question.id, user.id, "zh-CN");
  const answer = await ask.stepAskTurn(question.id, user.id, "zh-CN");
  assert.equal(answer.status, "completed", answer.error);
  assert.ok(answer.citations.some(item => item.url.includes(`/docs/sources/${imported.sourceId}?version=${imported.versionId}`)));
  assert.ok(workflow.listWorkflowNodes("ask", question.id).some(item => item.node === "compose"));
  console.log(JSON.stringify({ parsedFiles: prepared.parsed_files, indexedChunks: prepared.chunk_count, processedChunks: build.processed_chunks, reviewedCandidates: candidates.length, publishedFacts: published.length, askMode: answer.mode, citations: answer.citations.length, knowledgeNodes: workflow.listWorkflowNodes("source", build.id).map(item => item.node), askNodes: workflow.listWorkflowNodes("ask", question.id).map(item => item.node) }, null, 2));
}

main().finally(() => { db.closeDb(); fs.rmSync(root, { recursive: true, force: true }); }).catch(error => { console.error(error); process.exitCode = 1; });
