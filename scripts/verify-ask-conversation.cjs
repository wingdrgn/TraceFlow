const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "traceflow-ask-"));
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
const knowledge = require("../src/lib/agent/source-knowledge.ts");
const ask = require("../src/lib/ask-conversation.ts");
const baTool = require("../src/agent/tools/requirements/read-traceability.ts");
const agentRegistry = require("../src/agent/registry/index.ts");
const traceabilitySkill = require("../src/agent/skills/requirement-traceability/index.ts");

async function login(user) {
  sessionToken = await session.signSession({ sub: String(user.id), email: user.email, name: user.name, role: user.role });
  await auth.getCurrentUser();
}

async function main() {
  db.getDb();
  const user = db.get("SELECT * FROM users WHERE role='pm' AND active=1 LIMIT 1");
  const other = db.get("SELECT * FROM users WHERE role='admin' AND active=1 LIMIT 1");
  await login(user);
  assert.throws(() => ask.startAskTurn("@unknown REQ-003", user.id), /Unknown Agent/);
  assert.throws(() => ask.startAskTurn("@BA analyze this", user.id), /requirement key/);
  assert.equal(traceabilitySkill.requirementTraceabilitySkill.name, "requirement-traceability");
  assert.doesNotMatch(traceabilitySkill.loadRequirementTraceabilitySkill(), /^---/);
  const baTurn = ask.startAskTurn("@requirement-traceability REQ-003 analyze delivery traceability", user.id);
  assert.equal(baTurn.agent_ref, "agent.requirement-traceability-analyst@1");
  const baManifest = JSON.parse(db.get("SELECT agent_manifest_json FROM ask_turns WHERE id=?", baTurn.id).agent_manifest_json);
  assert.equal(baManifest.requirementKey, "REQ-003");
  const baAnswer = await ask.stepAskTurn(baTurn.id, user.id, "en");
  assert.equal(baAnswer.status, "completed");
  assert.equal(baAnswer.mode, "fallback");
  assert.match(baAnswer.answer, /REQ-003/);
  assert.ok(baAnswer.citations.some(citation => citation.url.startsWith("/requirements/")));
  assert.ok(baAnswer.events.some(event => event.stage === "ba_review"));
  db.run("UPDATE ask_turns SET status='failed' WHERE id=?", baTurn.id);
  const baRetry = ask.retryAskTurn(baTurn.id, user.id);
  assert.equal(baRetry.agent_ref, "agent.requirement-traceability-analyst@1");
  assert.equal((await ask.stepAskTurn(baTurn.id, user.id, "en")).status, "completed");
  assert.equal(JSON.parse(db.get("SELECT agent_manifest_json FROM ask_turns WHERE id=?", baTurn.id).agent_manifest_json).skillDigest, baManifest.skillDigest);
  const legacyTurn = ask.startAskTurn("@BA REQ-003 inspect legacy links", user.id);
  assert.equal(legacyTurn.agent_ref, "agent.requirement-traceability-analyst@1");
  const legacyManifest = { ...agentRegistry.legacyBaManifestRefs, requirementKey: "REQ-003", workspaceId: baManifest.workspaceId, actorId: user.id };
  db.run("UPDATE ask_turns SET agent_ref=?,agent_manifest_json=? WHERE id=?", legacyManifest.agentRef, JSON.stringify(legacyManifest), legacyTurn.id);
  assert.equal((await ask.stepAskTurn(legacyTurn.id, user.id, "en")).status, "completed");
  assert.equal((await ask.stepAskTurn(legacyTurn.id, user.id, "en")).agent_ref, "agent.ba@1");
  assert.throws(() => baTool.authorizedTraceabilityRead({
    actorId: user.id, workspaceId: baManifest.workspaceId, requirementKey: "REQ-003", onRead() {},
  }, "REQ-002"), /differs/);
  assert.throws(() => baTool.authorizedTraceabilityRead({
    actorId: -1, workspaceId: baManifest.workspaceId, requirementKey: "REQ-003", onRead() {},
  }, "REQ-003"), /Permission denied/);
  const sdkFetch = global.fetch;
  let sdkCalls = 0;
  process.env.OPENAI_API_KEY = "disposable-sdk-test-key";
  process.env.OPENAI_BASE_URL = "https://model.invalid/v1";
  process.env.OPENAI_MODEL = "mock-ba";
  global.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    assert.equal(request.model, "mock-ba");
    sdkCalls++;
    const message = sdkCalls === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "call_ba_1", type: "function", function: { name: "read_requirement_traceability", arguments: '{"requirementKey":"REQ-003"}' } }] }
      : { role: "assistant", content: "REQ-003 has linked delivery records. See the requirement citation." };
    return new Response(JSON.stringify({
      id: `chatcmpl-ba-${sdkCalls}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: "mock-ba",
      choices: [{ index: 0, finish_reason: sdkCalls === 1 ? "tool_calls" : "stop", message }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const sdkTurn = ask.startAskTurn("@BA REQ-003 summarize traceability", user.id);
  const sdkAnswer = await ask.stepAskTurn(sdkTurn.id, user.id, "en");
  assert.equal(sdkAnswer.mode, "llm");
  assert.equal(sdkCalls, 2);
  assert.ok(sdkAnswer.citations.some(citation => citation.url.startsWith("/requirements/")));
  global.fetch = async () => new Response(JSON.stringify({ error: { message: "Disposable model failure" } }), { status: 400, headers: { "content-type": "application/json" } });
  const failedModelTurn = ask.startAskTurn("@BA REQ-003 check gaps", user.id);
  const failedModelAnswer = await ask.stepAskTurn(failedModelTurn.id, user.id, "en");
  assert.equal(failedModelAnswer.mode, "fallback");
  assert.equal(failedModelAnswer.status, "completed");
  assert.ok(failedModelAnswer.citations.some(citation => citation.url.startsWith("/requirements/")));
  global.fetch = sdkFetch;
  process.env.OPENAI_API_KEY = "";
  const imported = await source.importSource({ name: "Order guide", kind: "file", userId: user.id, files: [
    { relativePath: "guide/order.md", bytes: Buffer.from("订单服务负责创建订单。\n创建订单前必须校验库存。") },
  ] });
  const turn = ask.startAskTurn("创建订单前必须校验什么？", user.id);
  assert.equal(turn.status, "pending");
  const searched = await ask.stepAskTurn(turn.id, user.id, "zh-CN");
  assert.equal(searched.status, "composing");
  assert.ok(searched.events.some(event => event.stage === "retrieved"));
  const done = await ask.stepAskTurn(turn.id, user.id, "zh-CN");
  assert.equal(done.status, "completed");
  assert.equal(done.mode, "fallback");
  assert.ok(done.citations.some(citation => citation.url.includes(`/docs/sources/${imported.sourceId}?version=${imported.versionId}`) && citation.url.endsWith("#L2")));
  assert.match(done.answer, /库存/);
  assert.equal(ask.getAskThread(turn.thread_id, user.id).turns[0].events.at(-1).stage, "completed");
  const unfinishedBuild = knowledge.startSourceKnowledge(imported.sourceId, user.id, async () => "");
  const file = source.listSourceFiles(imported.versionId)[0];
  db.run("INSERT INTO knowledge_facts(project_id,run_id,fact,source_file_id,source_version_id,line_number,quote,status,created_at) VALUES (?,?,?,?,?,?,?,'published',?)",
    db.get("SELECT project_id FROM sources WHERE id=?", imported.sourceId).project_id, unfinishedBuild.id, "月球审计必须经过三天", file.id, imported.versionId, 1, "订单服务负责创建订单。", new Date().toISOString());
  const unbuiltQuestion = ask.startAskTurn("月球审计", user.id);
  await ask.stepAskTurn(unbuiltQuestion.id, user.id, "zh-CN");
  const unbuiltAnswer = await ask.stepAskTurn(unbuiltQuestion.id, user.id, "zh-CN");
  assert.equal(unbuiltAnswer.citations.some(citation => citation.type === "source"), false, "Incomplete knowledge builds must not enter answers");
  const followup = ask.startAskTurn("库存不足时呢？", user.id, turn.thread_id);
  assert.equal(ask.getAskThread(turn.thread_id, user.id).turns.length, 2);
  assert.equal(followup.thread_id, turn.thread_id);
  const originalFetch = global.fetch;
  let modelInput = "";
  process.env.DEEPSEEK_API_KEY = "disposable-test-key";
  process.env.DEEPSEEK_BASE_URL = "http://model.invalid";
  global.fetch = async (_url, options) => {
    modelInput = JSON.parse(options.body).messages.at(-1).content;
    return new Response(JSON.stringify({ choices: [{ message: { content: "创建订单前必须校验库存。[1]" } }], model: "mock-model" }), { status: 200 });
  };
  const modeled = await ask.stepAskTurn(followup.id, user.id, "zh-CN");
  assert.equal(modeled.status, "composing");
  const modeledAnswer = await ask.stepAskTurn(followup.id, user.id, "zh-CN");
  assert.equal(modeledAnswer.mode, "llm");
  assert.equal(modeledAnswer.model, "mock-model");
  assert.match(modelInput, /Previous conversation:/);
  assert.match(modelInput, /Current evidence:/);
  global.fetch = originalFetch;
  process.env.DEEPSEEK_API_KEY = "";
  const staleTurn = ask.startAskTurn("创建订单前必须校验库存吗？", user.id);
  assert.equal((await ask.stepAskTurn(staleTurn.id, user.id, "zh-CN")).status, "composing");
  const revised = await source.importSource({ name: "Order guide", kind: "file", sourceId: imported.sourceId, userId: user.id, files: [
    { relativePath: "guide/order.md", bytes: Buffer.from("订单服务改用风控校验。") },
  ] });
  assert.equal(revised.duplicate, false);
  const refreshed = await ask.stepAskTurn(staleTurn.id, user.id, "zh-CN");
  assert.equal(refreshed.status, "pending");
  assert.ok(refreshed.events.some(event => event.stage === "refresh_evidence"));
  await ask.stepAskTurn(staleTurn.id, user.id, "zh-CN");
  const staleDone = await ask.stepAskTurn(staleTurn.id, user.id, "zh-CN");
  assert.equal(staleDone.citations.some(citation => citation.type === "source" && citation.url.includes(`version=${imported.versionId}`)), false);
  const afterRevision = ask.startAskTurn("创建订单前必须校验库存吗？", user.id);
  await ask.stepAskTurn(afterRevision.id, user.id, "zh-CN");
  const revisedAnswer = await ask.stepAskTurn(afterRevision.id, user.id, "zh-CN");
  assert.equal(revisedAnswer.citations.some(citation => citation.type === "source" && citation.url.includes(`version=${imported.versionId}`)), false);
  assert.ok(ask.getAskThread(turn.thread_id, user.id).turns[0].citations.some(citation => citation.url.includes(`version=${imported.versionId}`)), "Historical answers retain fixed citations");

  await login(other);
  assert.equal(ask.getAskThread(turn.thread_id, other.id), undefined);
  assert.equal(ask.listAskThreads(other.id).length, 0);
  assert.throws(() => ask.startAskTurn("Hi", other.id, turn.thread_id), /not found/i);
  await assert.rejects(() => ask.stepAskTurn(turn.id, other.id, "zh-CN"), /not found/i);

  await login(user);
  const otherWorkspace = db.getDb().prepare("INSERT INTO projects(key,name,created_at) VALUES ('ASKOTHER','Other',?)").run(new Date().toISOString()).lastInsertRowid;
  db.getDb().prepare("INSERT INTO workspace_members(project_id,user_id,role,created_at) VALUES (?,?,'manager',?)").run(otherWorkspace, user.id, new Date().toISOString());
  await workspace.setWorkspaceSelection(user.id, Number(otherWorkspace));
  await auth.getCurrentUser();
  assert.equal(ask.getAskThread(baTurn.thread_id, user.id), undefined);
  assert.throws(() => baTool.authorizedTraceabilityRead({
    actorId: user.id, workspaceId: baManifest.workspaceId, requirementKey: "REQ-003", onRead() {},
  }, "REQ-003"), /Workspace access denied/);
  assert.equal(ask.getAskThread(turn.thread_id, user.id), undefined);
  assert.equal(ask.listAskThreads(user.id).length, 0);
  const missingBa = ask.startAskTurn("@BA REQ-003 analyze delivery traceability", user.id);
  const missingAnswer = await ask.stepAskTurn(missingBa.id, user.id, "en");
  assert.equal(missingAnswer.status, "completed");
  assert.equal(missingAnswer.citations.length, 0);
  assert.match(missingAnswer.answer, /not found in the current Workspace/);
  const isolated = ask.startAskTurn("创建订单前必须校验什么？", user.id);
  await ask.stepAskTurn(isolated.id, user.id, "zh-CN");
  const isolatedDone = await ask.stepAskTurn(isolated.id, user.id, "zh-CN");
  assert.equal(isolatedDone.citations.some(citation => citation.type === "source"), false);
  console.log("PASS: saved-source citations, BA fallback and Tool authorization, real stages, owner and Workspace isolation.");
}

main().finally(() => { db.closeDb(); fs.rmSync(root, { recursive: true, force: true }); }).catch(error => { console.error(error); process.exitCode = 1; });
