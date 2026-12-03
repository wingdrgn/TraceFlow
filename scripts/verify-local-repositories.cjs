const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const Module = require("node:module");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "traceflow-local-repository-"));
const repositoryPath = path.join(root, "sample-project");
fs.mkdirSync(repositoryPath);
fs.mkdirSync(path.join(root, "plain-folder"));
process.env.DB_PATH = path.join(root, "app.db");
process.env.TRACEFLOW_STORAGE_ROOT = path.join(root, "originals");
process.env.TRACEFLOW_LOCAL_SOURCE_ROOTS = root;
process.env.DEEPSEEK_API_KEY = "";
process.env.OPENAI_API_KEY = "";

function git(...args) { return execFileSync("git", ["-C", repositoryPath, ...args], { encoding: "utf8" }).trim(); }
git("init");
git("config", "user.name", "Test");
git("config", "user.email", "test@example.invalid");
fs.mkdirSync(path.join(repositoryPath, "src"));
fs.writeFileSync(path.join(repositoryPath, "src", "order.ts"), "export function closeOrder() { return '订单超时 order timeout'; }\n");
git("add", ".");
git("commit", "-m", "initial");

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
const repositories = require("../src/lib/local-repositories.ts");
const search = require("../src/modules/repositories/search-impact-evidence.ts");
const ask = require("../src/lib/ask-conversation.ts");

async function main() {
  db.getDb();
  const user = db.get("SELECT * FROM users WHERE role='pm' AND active=1 LIMIT 1");
  sessionToken = await session.signSession({ sub: String(user.id), email: user.email, name: user.name, role: user.role });
  await auth.getCurrentUser();
  assert.equal((await repositories.inspectLocalDirectory(path.join(root, "plain-folder"))).isGit, false);
  await assert.rejects(repositories.inspectLocalDirectory(path.join(repositoryPath, "src")), /Git repository root/);
  fs.mkdirSync(path.join(root, "invalid-git"));
  fs.mkdirSync(path.join(root, "invalid-git", ".git"));
  await assert.rejects(repositories.inspectLocalDirectory(path.join(root, "invalid-git")));
  const detected = await repositories.inspectLocalDirectory(repositoryPath);
  assert.equal(detected.isGit, true);
  assert.equal(detected.headCommit, git("rev-parse", "HEAD"));
  assert.ok(detected.branch);
  const linked = await repositories.registerLocalRepository({ directory: repositoryPath, name: "Orders", userId: user.id });
  assert.equal(linked.duplicate, false);
  assert.equal((await repositories.registerLocalRepository({ directory: repositoryPath, name: "Orders", userId: user.id })).duplicate, true);
  assert.equal(fs.existsSync(process.env.TRACEFLOW_STORAGE_ROOT), false);
  assert.deepEqual(await repositories.listRepositoryFiles(linked.sourceId), ["src/order.ts"]);
  const first = await repositories.readRepositoryFile(linked.sourceId, "src/order.ts");
  assert.match(first.content, /order timeout/);
  const evidence = await search.searchRepositoryImpactEvidence("order timeout");
  assert.ok(evidence.evidence.some(item => item.kind === "repository" && item.url.includes("sha256=")));
  const turn = ask.startAskTurn("@BA REQ-003 order timeout 影响范围", user.id);
  const answer = await ask.stepAskTurn(turn.id, user.id, "zh-CN");
  assert.equal(answer.status, "completed");
  const report = JSON.parse(db.get("SELECT report_json FROM ba_impact_reports WHERE ask_turn_id=?", turn.id).report_json);
  assert.ok(report.evidence.some(item => item.kind === "repository" && item.url.includes("sha256=")));
  assert.equal((await repositories.listLocalDirectories(root)).directories.includes(fs.realpathSync(repositoryPath)), true);
  await assert.rejects(repositories.resolveLocalDirectory(os.homedir()), /outside the allowed roots/);
  await assert.rejects(repositories.readRepositoryFile(linked.sourceId, "../app.db"), /Invalid repository file path/);
  fs.writeFileSync(path.join(repositoryPath, "src", "order.ts"), "export const changed = true;\n");
  const second = await repositories.readRepositoryFile(linked.sourceId, "src/order.ts");
  assert.notEqual(first.sha256, second.sha256);
  assert.equal(second.dirty, true);
  const otherProject = db.getDb().prepare("INSERT INTO projects (key,name,status,created_at) VALUES ('OTHER_LOCAL','Other','active',?)").run(new Date().toISOString()).lastInsertRowid;
  db.getDb().prepare("INSERT INTO workspace_members (project_id,user_id,role,created_at) VALUES (?,?,?,?)").run(otherProject, user.id, "member", new Date().toISOString());
  await workspace.setWorkspaceSelection(user.id, Number(otherProject));
  assert.equal(repositories.getLocalRepository(linked.sourceId), undefined);
  assert.deepEqual(repositories.listLocalRepositories(), []);
  await assert.rejects(repositories.readRepositoryFile(linked.sourceId, "src/order.ts"), /Repository not found/);
  console.log("Local repository verification passed: detection, no copy, branch, on-demand reads, changed hash, path and Workspace isolation.");
}

main().finally(() => { db.closeDb(); fs.rmSync(root, { recursive: true, force: true }); }).catch(error => { console.error(error); process.exitCode = 1; });
