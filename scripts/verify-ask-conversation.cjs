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
const impactTool = require("../src/agent/tools/requirements/read-impact-evidence.ts");
const impactAnalysis = require("../src/modules/requirements/impact-analysis.ts");
const impactReport = require("../src/modules/requirements/impact-report.ts");
const agentRegistry = require("../src/agent/registry/index.ts");
const agentCatalog = require("../src/agent/catalog.ts");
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
  assert.deepEqual(Object.keys(agentRegistry.agentMentions), ["ba"]);
  assert.equal(agentRegistry.agentRegistry.filter(item => item.kind === "agent" && item.status === "published").length, 1);
  assert.equal(agentCatalog.listAgentCatalog()[0].agentRef, "agent.business-analyst@1");
  assert.throws(() => ask.startAskTurn("@unknown REQ-003", user.id), /Unknown Agent/);
  assert.throws(() => ask.startAskTurn("@requirement-traceability REQ-003", user.id), /Unknown Agent/);
  const unclearTurn = ask.startAskTurn("@BA 分析影响范围", user.id);
  const unclearAnswer = await ask.stepAskTurn(unclearTurn.id, user.id, "zh-CN");
  assert.equal(unclearAnswer.status, "completed");
  assert.match(unclearAnswer.answer, /补充功能名称/);
  assert.equal(traceabilitySkill.requirementTraceabilitySkill.name, "requirement-traceability");
  assert.equal(impactAnalysis.isConcreteImpactProposal("订单超时关闭时间缩短到15分钟"), true);
  assert.doesNotMatch(traceabilitySkill.loadRequirementTraceabilitySkill(), /^---/);
  const baTurn = ask.startAskTurn("@BA REQ-003 analyze delivery traceability", user.id);
  assert.equal(baTurn.agent_ref, "agent.business-analyst@1");
  const baManifest = JSON.parse(db.get("SELECT agent_manifest_json FROM ask_turns WHERE id=?", baTurn.id).agent_manifest_json);
  assert.equal(baManifest.requirementKey, "REQ-003");
  const baAnswer = await ask.stepAskTurn(baTurn.id, user.id, "en");
  assert.equal(baAnswer.status, "completed");
  assert.equal(baAnswer.mode, "fallback");
  assert.match(baAnswer.answer, /REQ-003/);
  assert.ok(baAnswer.citations.some(citation => citation.url.startsWith("/requirements/")));
  assert.ok(baAnswer.events.some(event => event.stage === "ba_review"));
  const naturalTraceTurn = ask.startAskTurn("@BA 订单超时关闭的任务和测试追溯情况", user.id);
  const naturalTraceAnswer = await ask.stepAskTurn(naturalTraceTurn.id, user.id, "zh-CN");
  assert.equal(naturalTraceAnswer.status, "completed");
  assert.match(naturalTraceAnswer.answer, /REQ-003/);
  assert.equal(JSON.parse(db.get("SELECT agent_manifest_json FROM ask_turns WHERE id=?", naturalTraceTurn.id).agent_manifest_json).requirementKey, "REQ-003");
  const documentTurn = ask.startAskTurn("@BA 分片扫描参数的需求追溯情况", user.id);
  const documentAnswer = await ask.stepAskTurn(documentTurn.id, user.id, "zh-CN");
  assert.equal(documentAnswer.status, "completed");
  assert.match(documentAnswer.answer, /REQ-003/);
  assert.ok(documentAnswer.citations.some(citation => citation.url.startsWith("/docs/")));
  db.run("UPDATE ask_turns SET status='failed' WHERE id=?", baTurn.id);
  const baRetry = ask.retryAskTurn(baTurn.id, user.id);
  assert.equal(baRetry.agent_ref, "agent.business-analyst@1");
  assert.equal((await ask.stepAskTurn(baTurn.id, user.id, "en")).status, "completed");
  assert.equal(JSON.parse(db.get("SELECT agent_manifest_json FROM ask_turns WHERE id=?", baTurn.id).agent_manifest_json).skillDigest, baManifest.skillDigest);
  for (const oldRef of ["agent.ba@1", "agent.ba@2"]) {
    const removedTurn = ask.startAskTurn("@BA REQ-003 inspect links", user.id);
    const removedManifest = { ...baManifest, agentRef: oldRef };
    db.run("UPDATE ask_turns SET agent_ref=?,agent_manifest_json=? WHERE id=?", oldRef, JSON.stringify(removedManifest), removedTurn.id);
    assert.equal((await ask.stepAskTurn(removedTurn.id, user.id, "en")).status, "failed");
    assert.throws(() => ask.retryAskTurn(removedTurn.id, user.id), /unavailable/);
  }
  const completedOldTurn = ask.startAskTurn("@BA REQ-003 show current links", user.id);
  await ask.stepAskTurn(completedOldTurn.id, user.id, "en");
  db.run("UPDATE ask_turns SET agent_ref='agent.ba@2' WHERE id=?", completedOldTurn.id);
  assert.match(ask.getAskThread(completedOldTurn.thread_id, user.id).turns[0].answer, /REQ-003/);
  const impactTurn = ask.startAskTurn("@BA REQ-003 新增审计要求，会影响什么？", user.id);
  assert.equal(impactTurn.agent_ref, "agent.business-analyst@1");
  const impactManifest = JSON.parse(db.get("SELECT agent_manifest_json FROM ask_turns WHERE id=?", impactTurn.id).agent_manifest_json);
  assert.equal(impactManifest.capability, "impact");
  const impactAnswer = await ask.stepAskTurn(impactTurn.id, user.id, "zh-CN");
  assert.equal(impactAnswer.status, "completed");
  assert.match(impactAnswer.answer, /逐项报告/);
  const savedImpact = db.get("SELECT id,report_json FROM ba_impact_reports WHERE ask_turn_id=?", impactTurn.id);
  assert.ok(savedImpact);
  const parsedImpact = JSON.parse(savedImpact.report_json);
  assert.equal(parsedImpact.status, "limited");
  assert.ok(parsedImpact.findings.some(item => item.evidenceClass === "direct_link"));
  assert.equal(impactReport.parseModelImpactOutput({ changeItems: [{ text: "新增审计要求" }], hypotheses: [{ changeItemId: "C1", evidenceIds: ["E999"], claim: "Unsupported impact claim", verificationAction: "Verify the underlying record" }] },
    impactTool.authorizedImpactRead({ actorId: user.id, workspaceId: impactManifest.workspaceId, requirementKey: "REQ-003", proposal: "新增审计要求", onRead() {} }, "REQ-003")), null);
  assert.ok(impactReport.getImpactReport(savedImpact.id, user.id));
  assert.equal(impactReport.getImpactReport(savedImpact.id, other.id), null);
  assert.throws(() => impactTool.authorizedImpactRead({ actorId: user.id, workspaceId: impactManifest.workspaceId,
    requirementKey: "REQ-003", proposal: "新增审计要求", onRead() {} }, "REQ-002"), /differs/);
  const inventoryTurn = ask.startAskTurn("@BA REQ-003 的变更会影响什么？", user.id);
  await ask.stepAskTurn(inventoryTurn.id, user.id, "zh-CN");
  const scopeReport = JSON.parse(db.get("SELECT report_json FROM ba_impact_reports WHERE ask_turn_id=?", inventoryTurn.id).report_json);
  assert.equal(scopeReport.status, "limited");
  assert.equal(scopeReport.coverage.searchedSources, true);
  assert.ok(scopeReport.changeItems.length > 0);
  assert.doesNotMatch((await ask.stepAskTurn(inventoryTurn.id, user.id, "zh-CN")).answer, /需要具体的拟议变化/);
  const naturalImpactTurn = ask.startAskTurn("@BA 订单超时关闭时间缩短会影响哪些功能和测试？", user.id);
  const naturalImpactAnswer = await ask.stepAskTurn(naturalImpactTurn.id, user.id, "zh-CN");
  assert.equal(naturalImpactAnswer.status, "completed");
  assert.match(naturalImpactAnswer.answer, /逐项报告/);
  assert.equal(JSON.parse(db.get("SELECT agent_manifest_json FROM ask_turns WHERE id=?", naturalImpactTurn.id).agent_manifest_json).requirementKey, "REQ-003");
  const seededChange = db.get("SELECT key FROM change_requests WHERE requirement_id=(SELECT id FROM requirements WHERE key='REQ-003') LIMIT 1");
  if (seededChange) {
    const crTurn = ask.startAskTurn(`@BA ${seededChange.key} 影响范围`, user.id);
    const crAnswer = await ask.stepAskTurn(crTurn.id, user.id, "zh-CN");
    assert.equal(crAnswer.status, "completed");
    assert.equal(JSON.parse(db.get("SELECT report_json FROM ba_impact_reports WHERE ask_turn_id=?", crTurn.id).report_json).change.key, seededChange.key);
  }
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
  sdkCalls = 0;
  global.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    sdkCalls++;
    const message = sdkCalls === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "call_impact_1", type: "function", function: { name: "read_requirement_impact_evidence", arguments: '{"requirementKey":"REQ-003"}' } }] }
      : { role: "assistant", content: JSON.stringify({ changeItems: [{ text: "新增审计要求" }], hypotheses: [{ changeItemId: "C1", evidenceIds: ["E2"], claim: "The linked delivery work may need an audit step.", verificationAction: "Confirm the audit rule with the BA and owner." }] }) };
    return new Response(JSON.stringify({ id: `chatcmpl-impact-${sdkCalls}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: request.model,
      choices: [{ index: 0, finish_reason: sdkCalls === 1 ? "tool_calls" : "stop", message }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const sdkImpactTurn = ask.startAskTurn("@BA REQ-003 新增审计要求，影响哪些功能？", user.id);
  const sdkImpactAnswer = await ask.stepAskTurn(sdkImpactTurn.id, user.id, "en");
  assert.equal(sdkImpactAnswer.mode, "llm");
  assert.equal(sdkCalls, 2);
  const sdkImpactReport = JSON.parse(db.get("SELECT report_json FROM ba_impact_reports WHERE ask_turn_id=?", sdkImpactTurn.id).report_json);
  assert.equal(sdkImpactReport.status, "ready_for_review");
  assert.ok(sdkImpactReport.findings.some(item => item.evidenceClass === "unverified" && item.evidenceIds.includes("E2")));
  sdkCalls = 0;
  global.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    sdkCalls++;
    const title = db.get("SELECT title FROM requirements WHERE key='REQ-003'").title;
    const message = sdkCalls === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "call_scope", type: "function", function: { name: "read_requirement_impact_evidence", arguments: '{"requirementKey":"REQ-003"}' } }] }
      : { role: "assistant", content: JSON.stringify({ changeItems: [{ text: title }], hypotheses: [{ changeItemId: "C1", evidenceIds: ["E2"], claim: "The requirement may affect linked delivery work.", verificationAction: "Confirm the linked work with the owner." }] }) };
    return new Response(JSON.stringify({ id: `chatcmpl-scope-${sdkCalls}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: request.model,
      choices: [{ index: 0, finish_reason: sdkCalls === 1 ? "tool_calls" : "stop", message }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const sdkScopeTurn = ask.startAskTurn("@BA REQ-003 的影响范围是什么？", user.id);
  const sdkScopeAnswer = await ask.stepAskTurn(sdkScopeTurn.id, user.id, "zh-CN");
  assert.equal(sdkScopeAnswer.mode, "llm");
  assert.equal(sdkCalls, 2);
  assert.equal(JSON.parse(db.get("SELECT report_json FROM ba_impact_reports WHERE ask_turn_id=?", sdkScopeTurn.id).report_json).status, "ready_for_review");
  sdkCalls = 0;
  global.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    sdkCalls++;
    if (sdkCalls === 2) db.run("UPDATE requirements SET updated_at=? WHERE key='REQ-003'", new Date(Date.now() + 1000).toISOString());
    const message = sdkCalls === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "call_impact_stale", type: "function", function: { name: "read_requirement_impact_evidence", arguments: '{"requirementKey":"REQ-003"}' } }] }
      : { role: "assistant", content: JSON.stringify({ changeItems: [{ text: "新增审计要求" }], hypotheses: [] }) };
    return new Response(JSON.stringify({ id: `chatcmpl-impact-stale-${sdkCalls}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model: request.model,
      choices: [{ index: 0, finish_reason: sdkCalls === 1 ? "tool_calls" : "stop", message }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const staleImpactTurn = ask.startAskTurn("@BA REQ-003 新增审计要求，影响哪些模块？", user.id);
  assert.equal((await ask.stepAskTurn(staleImpactTurn.id, user.id, "en")).mode, "fallback");
  assert.equal(JSON.parse(db.get("SELECT report_json FROM ba_impact_reports WHERE ask_turn_id=?", staleImpactTurn.id).report_json).status, "stale");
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
  const sourceImpact = impactTool.authorizedImpactRead({ actorId: user.id, workspaceId: impactManifest.workspaceId,
    requirementKey: "REQ-003", proposal: "新增库存校验", onRead() {} }, "REQ-003");
  assert.ok(sourceImpact.evidence.some(item => item.kind === "source" && item.url.includes(`version=${imported.versionId}`)));
  const noModel = ask.startAskTurn("中美建交的时间", user.id);
  const noModelAnswer = await ask.stepAskTurn(noModel.id, user.id, "zh-CN");
  assert.equal(noModelAnswer.status, "completed");
  assert.equal(noModelAnswer.resolved_route, "");
  assert.equal(noModelAnswer.citations.length, 0);
  assert.match(noModelAnswer.answer, /模型/);
  const identifier = ask.startAskTurn("REQ-003 的测试缺口", user.id);
  const identifierStep = await ask.stepAskTurn(identifier.id, user.id, "zh-CN");
  assert.equal(identifierStep.resolved_route, "workspace");
  assert.ok(identifierStep.events.some(event => event.stage === "retrieved"));
  if (identifierStep.status === "composing") await ask.stepAskTurn(identifier.id, user.id, "zh-CN");

  const originalFetch = global.fetch;
  process.env.DEEPSEEK_API_KEY = "disposable-test-key";
  process.env.DEEPSEEK_BASE_URL = "http://model.invalid";
  let plannerCalls = 0;
  let answerCalls = 0;
  let lastGeneralMessages = "";
  let lastGroundedMessages = "";
  let malformed = false;
  let failAnswer = false;
  let invalidCitations = false;
  global.fetch = async (_url, options) => {
    const messages = JSON.parse(options.body).messages;
    const system = messages[0].content;
    let content;
    if (system.startsWith("Interpret the latest")) {
      plannerCalls++;
      const input = JSON.parse(messages[1].content);
      const q = input.question;
      if (malformed) content = "not JSON";
      else if (/中美建交/.test(q)) content = JSON.stringify({ kind: "general", standaloneQuestion: q, referentKeys: [], reasonCode: "public_knowledge" });
      else if (/解释幂等/.test(q)) content = JSON.stringify({ kind: "mixed", standaloneQuestion: q, searchQuery: "订单服务 创建订单 库存", referentKeys: [], reasonCode: "mixed_request" });
      else if (/哪个需求/.test(q)) content = JSON.stringify({ kind: "clarify", standaloneQuestion: q, referentKeys: [], reasonCode: "ambiguous_reference", clarification: "你指哪个需求？" });
      else if (/库存不足时呢/.test(q)) content = JSON.stringify({ kind: "workspace", standaloneQuestion: "订单服务创建订单时库存不足如何处理？", searchQuery: "订单服务 创建订单 库存", referentKeys: [], reasonCode: "follow_up" });
      else content = JSON.stringify({ kind: "workspace", standaloneQuestion: q, searchQuery: "订单服务 创建订单 库存", referentKeys: [], reasonCode: "project_reference" });
    } else {
      answerCalls++;
      if (failAnswer) return new Response("unavailable", { status: 503 });
      if (system.includes("no Workspace evidence")) {
        lastGeneralMessages = JSON.stringify(messages);
        content = "1979 年 1 月 1 日。";
      } else {
        lastGroundedMessages = JSON.stringify(messages);
        content = invalidCitations ? "库存一定充足。[99]" : "订单服务创建订单前校验库存。[1]";
      }
    }
    return new Response(JSON.stringify({ choices: [{ message: { content } }], model: "mock-model" }), { status: 200 });
  };
  const general = ask.startAskTurn("中美建交的时间", user.id);
  const generalAnswer = await ask.stepAskTurn(general.id, user.id, "zh-CN");
  assert.equal(generalAnswer.resolved_route, "general");
  assert.equal(generalAnswer.mode, "llm");
  assert.equal(generalAnswer.citations.length, 0);
  assert.doesNotMatch(lastGeneralMessages, /Order guide|订单服务负责创建订单|Current evidence/);
  assert.ok(generalAnswer.events.some(event => event.stage === "planner_succeeded"));
  const workspaceTurn = ask.startAskTurn("订单服务创建订单前校验什么？", user.id);
  const searched = await ask.stepAskTurn(workspaceTurn.id, user.id, "zh-CN");
  assert.equal(searched.status, "composing");
  const refs = JSON.parse(db.get("SELECT context_json FROM ask_turns WHERE id=?", workspaceTurn.id).context_json);
  assert.ok(refs.length > 0);
  assert.ok(refs.some(ref => ref.url.includes(`/docs/sources/${imported.sourceId}?version=${imported.versionId}`)), JSON.stringify(refs));
  assert.equal(JSON.stringify(refs).includes("订单服务负责创建订单"), false);
  const done = await ask.stepAskTurn(workspaceTurn.id, user.id, "zh-CN");
  assert.equal(done.mode, "llm");
  assert.ok(done.citations.length > 0, JSON.stringify({ done, refs }));
  assert.match(lastGroundedMessages, /订单服务负责创建订单/);
  invalidCitations = true;
  const invalidCitationTurn = ask.startAskTurn("订单服务创建订单前校验什么？", user.id);
  assert.equal((await ask.stepAskTurn(invalidCitationTurn.id, user.id, "zh-CN")).status, "composing");
  const invalidCitationAnswer = await ask.stepAskTurn(invalidCitationTurn.id, user.id, "zh-CN");
  assert.equal(invalidCitationAnswer.mode, "fallback");
  assert.ok(invalidCitationAnswer.events.some(event => event.stage === "model_output_rejected"));
  invalidCitations = false;
  const followup = ask.startAskTurn("库存不足时呢？", user.id, workspaceTurn.thread_id);
  assert.equal((await ask.stepAskTurn(followup.id, user.id, "zh-CN")).status, "composing");
  assert.equal((await ask.stepAskTurn(followup.id, user.id, "zh-CN")).status, "completed");
  assert.match(db.get("SELECT plan_json FROM ask_turns WHERE id=?", followup.id).plan_json, /库存不足如何处理/);
  const mixed = ask.startAskTurn("解释幂等，并说明我们的订单服务如何处理", user.id);
  assert.equal((await ask.stepAskTurn(mixed.id, user.id, "zh-CN")).status, "composing");
  assert.equal((await ask.stepAskTurn(mixed.id, user.id, "zh-CN")).resolved_route, "mixed");
  const clarification = ask.startAskTurn("哪个需求？", user.id);
  const clarified = await ask.stepAskTurn(clarification.id, user.id, "zh-CN");
  assert.equal(clarified.status, "completed");
  assert.match(clarified.answer, /哪个需求/);
  malformed = true;
  const badPlan = ask.startAskTurn("随机通用问题", user.id);
  const badPlanAnswer = await ask.stepAskTurn(badPlan.id, user.id, "zh-CN");
  assert.equal(badPlanAnswer.resolved_route, "");
  assert.equal(badPlanAnswer.citations.length, 0);
  malformed = false;
  failAnswer = true;
  const failed = ask.startAskTurn("中美建交的时间", user.id);
  const failedAnswer = await ask.stepAskTurn(failed.id, user.id, "zh-CN");
  assert.equal(failedAnswer.status, "completed");
  assert.equal(failedAnswer.mode, "unavailable");
  const beforeRetry = db.get("SELECT attempt_id FROM ask_turns WHERE id=?", failed.id).attempt_id;
  db.run("UPDATE ask_turns SET status='failed' WHERE id=?", failed.id);
  ask.retryAskTurn(failed.id, user.id);
  assert.equal(db.get("SELECT attempt_id FROM ask_turns WHERE id=?", failed.id).attempt_id, beforeRetry + 1);
  failAnswer = false;
  assert.equal((await ask.stepAskTurn(failed.id, user.id, "zh-CN")).status, "completed");
  const simultaneous = ask.startAskTurn("中美建交的时间", user.id);
  const callsBefore = plannerCalls;
  await Promise.all([ask.stepAskTurn(simultaneous.id, user.id, "zh-CN"), ask.stepAskTurn(simultaneous.id, user.id, "zh-CN")]);
  assert.equal(plannerCalls - callsBefore, 1);
  const stale = ask.startAskTurn("订单服务创建订单前校验什么？", user.id);
  assert.equal((await ask.stepAskTurn(stale.id, user.id, "zh-CN")).status, "composing");
  const revised = await source.importSource({ name: "Order guide", kind: "file", sourceId: imported.sourceId, userId: user.id, files: [
    { relativePath: "guide/order.md", bytes: Buffer.from("订单服务改用风控校验。") },
  ] });
  assert.equal(revised.duplicate, false);
  await ask.stepAskTurn(stale.id, user.id, "zh-CN");
  assert.ok(ask.getAskThread(stale.thread_id, user.id).turns[0].events.some(event => event.stage === "refresh_evidence"));
  const staleDone = await ask.stepAskTurn(stale.id, user.id, "zh-CN");
  assert.equal(staleDone.citations.some(citation => citation.url.includes(`version=${imported.versionId}`)), false);
  assert.deepEqual(ask.getAskThread(workspaceTurn.thread_id, user.id).turns[0].citations, done.citations);
  global.fetch = originalFetch;
  process.env.DEEPSEEK_API_KEY = "";
  await login(other);
  assert.equal(ask.getAskThread(workspaceTurn.thread_id, other.id), undefined);
  assert.equal(ask.listAskThreads(other.id).length, 0);
  assert.throws(() => ask.startAskTurn("Hi", other.id, workspaceTurn.thread_id), /not found/i);
  await assert.rejects(() => ask.stepAskTurn(workspaceTurn.id, other.id, "zh-CN"), /not found/i);

  await login(user);
  const otherWorkspace = db.getDb().prepare("INSERT INTO projects(key,name,created_at) VALUES ('ASKOTHER','Other',?)").run(new Date().toISOString()).lastInsertRowid;
  db.getDb().prepare("INSERT INTO workspace_members(project_id,user_id,role,created_at) VALUES (?,?,'manager',?)").run(otherWorkspace, user.id, new Date().toISOString());
  await workspace.setWorkspaceSelection(user.id, Number(otherWorkspace));
  await auth.getCurrentUser();
  assert.equal(ask.getAskThread(baTurn.thread_id, user.id), undefined);
  assert.throws(() => baTool.authorizedTraceabilityRead({
    actorId: user.id, workspaceId: baManifest.workspaceId, requirementKey: "REQ-003", onRead() {},
  }, "REQ-003"), /Workspace access denied/);
  assert.throws(() => impactTool.authorizedImpactRead({ actorId: user.id, workspaceId: impactManifest.workspaceId,
    requirementKey: "REQ-003", proposal: "新增审计要求", onRead() {} }, "REQ-003"), /Workspace access denied/);
  assert.equal(impactReport.getImpactReport(savedImpact.id, user.id), null);
  assert.equal(ask.getAskThread(workspaceTurn.thread_id, user.id), undefined);
  assert.equal(ask.listAskThreads(user.id).length, 0);
  const missingBa = ask.startAskTurn("@BA REQ-003 analyze delivery traceability", user.id);
  const missingAnswer = await ask.stepAskTurn(missingBa.id, user.id, "en");
  assert.equal(missingAnswer.status, "completed");
  assert.equal(missingAnswer.citations.length, 0);
  assert.match(missingAnswer.answer, /not found in this Workspace/);
  const isolatedBa = ask.startAskTurn("@BA 订单超时关闭会影响哪些模块？", user.id);
  const isolatedBaAnswer = await ask.stepAskTurn(isolatedBa.id, user.id, "zh-CN");
  assert.match(isolatedBaAnswer.answer, /没有找到足以确定分析对象的需求/);
  assert.equal(isolatedBaAnswer.citations.length, 0);
  const isolated = ask.startAskTurn("创建订单前必须校验什么？", user.id);
  await ask.stepAskTurn(isolated.id, user.id, "zh-CN");
  const isolatedDone = await ask.stepAskTurn(isolated.id, user.id, "zh-CN");
  assert.equal(isolatedDone.citations.some(citation => citation.type === "source"), false);
  console.log("PASS: general and Workspace routing, citations, model failure and retry, BA authorization, owner and Workspace isolation.");
}

main().finally(() => { db.closeDb(); fs.rmSync(root, { recursive: true, force: true }); }).catch(error => { console.error(error); process.exitCode = 1; });
