/** Isolated source import, versioning, file storage and Workspace boundary check. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "traceflow-source-verify-"));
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
    delete(name) { if (name === "traceflow_workspace") workspaceToken = null; else sessionToken = null; },
  }) };
  if (id === "next/navigation") return { redirect(target) { throw new Error(target); }, notFound() { throw new Error("NOT_FOUND"); }, useRouter() { return { refresh() {} }; } };
  if (id === "next/cache") return { revalidatePath() {} };
  return originalLoad.call(this, id, parent, isMain);
};
require("tsx/cjs");

const db = require("../src/lib/db/client.ts");
const session = require("../src/lib/session.ts");
const auth = require("../src/lib/auth.ts");
const workspace = require("../src/lib/workspace.ts");
const sources = require("../src/lib/source-import.ts");
const imports = require("../src/app/api/sources/import/route.ts");
const downloads = require("../src/app/api/sources/files/[id]/route.ts");

async function upload(name, kind, rows, sourceId) {
  const form = new FormData();
  form.set("name", name);
  form.set("kind", kind);
  if (sourceId) form.set("sourceId", String(sourceId));
  for (const [filename, relativePath, content] of rows) {
    form.append("files", new File([content], filename));
    form.append("paths", relativePath);
  }
  const response = await imports.POST(new Request("http://localhost/api/sources/import", { method: "POST", body: form, headers: { origin: "http://localhost" } }));
  return { status: response.status, body: await response.json() };
}

async function main() {
  db.getDb();
  const user = db.get("SELECT * FROM users WHERE role='pm' AND active=1 LIMIT 1");
  sessionToken = await session.signSession({ sub: String(user.id), email: user.email, name: user.name, role: user.role });
  await auth.getCurrentUser();
  const selected = workspace.selectedWorkspace(user);
  assert.equal(selected.key, "SHOP");
  const first = await upload("checkout", "folder", [["README.md", "checkout/README.md", "# Checkout\nhello"], ["cart.ts", "checkout/src/cart.ts", "export const cart = 1;"], ["logo.png", "checkout/logo.png", Buffer.from([0, 1, 2])]]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.duplicate, false);
  const sourceId = first.body.sourceId;
  const oldVersion = first.body.versionId;
  assert.equal(sources.listSources("cart").some(item => item.id === sourceId), true);
  const oldFiles = sources.listSourceFiles(oldVersion);
  assert.deepEqual(oldFiles.map(file => file.relative_path), ["checkout/README.md", "checkout/logo.png", "checkout/src/cart.ts"]);
  assert.equal(oldFiles.find(file => file.relative_path.endsWith("logo.png")).parse_status, "unsupported");
  assert.equal(oldFiles.find(file => file.relative_path.endsWith("cart.ts")).content_text, "export const cart = 1;");
  const oldRaw = await downloads.GET(new Request("http://localhost/api/sources/files/1"), { params: Promise.resolve({ id: String(oldFiles[0].id) }) });
  assert.equal(oldRaw.status, 200);
  assert.equal(await oldRaw.text(), "# Checkout\nhello");

  const duplicate = await upload("checkout", "folder", [["cart.ts", "checkout/src/cart.ts", "export const cart = 1;"], ["logo.png", "checkout/logo.png", Buffer.from([0, 1, 2])], ["README.md", "checkout/README.md", "# Checkout\nhello"]], sourceId);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(sources.listSourceVersions(sourceId).length, 1);

  const second = await upload("checkout", "folder", [["README.md", "checkout/README.md", "# Checkout\nhello"], ["cart.ts", "checkout/src/cart.ts", "export const cart = 2;"]], sourceId);
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(sources.listSourceVersions(sourceId).length, 2);
  assert.equal(sources.getSource(sourceId).current_version_id, second.body.versionId);
  assert.equal((await sources.readSourceFile(oldFiles.find(file => file.relative_path.endsWith("cart.ts")))).toString(), "export const cart = 1;");
  assert.equal(sources.listSourceFiles(second.body.versionId).some(file => file.relative_path.endsWith("logo.png")), false);
  const React = require("react");
  global.React = React;
  const { renderToStaticMarkup } = require("react-dom/server");
  const { I18nProvider } = require("../src/components/i18n/provider.tsx");
  const sourcePage = require("../src/app/(app)/docs/sources/[id]/page.tsx").default;
  const oldPage = await sourcePage({ params: Promise.resolve({ id: String(sourceId) }), searchParams: Promise.resolve({ version: String(oldVersion), file: String(oldFiles.find(file => file.relative_path.endsWith("cart.ts")).id) }) });
  const oldHtml = renderToStaticMarkup(React.createElement(I18nProvider, { locale: "zh-CN" }, oldPage));
  assert.match(oldHtml, /export const cart = 1;/);
  assert.match(oldHtml, new RegExp(`version=${oldVersion}(?:&amp;|&)file=`));
  db.run("UPDATE source_versions SET status='failed', error='parser interrupted' WHERE id=?", oldVersion);
  await sources.reprocessSourceVersion(sourceId, oldVersion);
  assert.equal(sources.getSourceVersion(sourceId, oldVersion).status, "ready");
  assert.equal(sources.getSource(sourceId).current_version_id, second.body.versionId, "Reprocessing an old version must not replace a newer version");

  const goodStorageRoot = process.env.TRACEFLOW_STORAGE_ROOT;
  const blockedStorageRoot = path.join(root, "not-a-directory");
  fs.writeFileSync(blockedStorageRoot, "block");
  process.env.TRACEFLOW_STORAGE_ROOT = blockedStorageRoot;
  const failed = await upload("checkout", "folder", [["cart.ts", "checkout/src/cart.ts", "export const cart = 3;"]], sourceId);
  process.env.TRACEFLOW_STORAGE_ROOT = goodStorageRoot;
  assert.equal(failed.status, 400);
  assert.equal(sources.getSource(sourceId).current_version_id, second.body.versionId, "A failed upload must not replace the current version");
  assert.equal(sources.listSourceVersions(sourceId)[0].status, "failed");

  const traversal = await upload("bad", "file", [["escape.txt", "../escape.txt", "bad"]]);
  assert.equal(traversal.status, 400);
  assert.equal(fs.existsSync(path.join(root, "escape.txt")), false);
  const workspaceId = db.getDb().prepare("INSERT INTO projects (key,name,created_at) VALUES ('OTHER','Other',?)").run(new Date().toISOString()).lastInsertRowid;
  db.getDb().prepare("INSERT INTO workspace_members (project_id,user_id,role,created_at) VALUES (?,?,'manager',?)").run(workspaceId, user.id, new Date().toISOString());
  await workspace.setWorkspaceSelection(user.id, Number(workspaceId));
  await auth.getCurrentUser();
  assert.equal(sources.getSource(sourceId), undefined, "Cross-workspace source detail must be hidden");
  assert.equal(sources.listSources().some(item => item.id === sourceId), false, "Cross-workspace source list must be hidden");
  assert.throws(() => db.run("UPDATE source_files SET relative_path=? WHERE id=?", "stolen.ts", oldFiles[0].id), /workspace boundary/);
  const denied = await downloads.GET(new Request("http://localhost/api/sources/files/1"), { params: Promise.resolve({ id: String(oldFiles[0].id) }) });
  assert.equal(denied.status, 404, "Cross-workspace original download must be denied");
  const crossWrite = await upload("checkout", "folder", [["x.ts", "checkout/x.ts", "x"]], sourceId);
  assert.equal(crossWrite.status, 400, "Cross-workspace update must be denied");
  console.log("Source import verification passed: upload, text/binary, duplicate, version, original, traversal, Workspace isolation.");
}

main().finally(() => { db.closeDb(); fs.rmSync(root, { recursive: true, force: true }); }).catch(error => { console.error(error); process.exitCode = 1; });
