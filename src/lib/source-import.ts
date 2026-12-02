import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { all, get, run, tx } from "@/lib/db/client";
import { currentWorkspaceId } from "@/lib/workspace";
import { publishParsedVersion } from "@/lib/source-processing";

export const MAX_SOURCE_FILES = 500;
export const MAX_SOURCE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_SOURCE_TOTAL_BYTES = 50 * 1024 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

export interface Source {
  id: number;
  project_id: number;
  name: string;
  kind: "file" | "folder";
  current_version_id: number | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

export interface SourceVersion {
  id: number;
  project_id: number;
  source_id: number;
  number: number;
  manifest_hash: string;
  status: "processing" | "ready" | "failed";
  file_count: number;
  total_bytes: number;
  error: string;
  created_by: number | null;
  created_at: string;
  published_at: string | null;
  current_processing_run_id: number | null;
}

export interface SourceFile {
  id: number;
  project_id: number;
  version_id: number;
  relative_path: string;
  storage_key: string;
  sha256: string;
  size_bytes: number;
  content_text: string | null;
  parse_status: "ready" | "unsupported" | "failed";
  parse_error: string;
}

export interface SourceListItem extends Source {
  version_number: number | null;
  version_status: SourceVersion["status"] | null;
  file_count: number | null;
  total_bytes: number | null;
  latest_status: SourceVersion["status"] | null;
}

export interface ImportFile {
  relativePath: string;
  bytes: Buffer;
}

function sha256(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function sourceStorageRoot(): string {
  const configured = process.env.TRACEFLOW_STORAGE_ROOT;
  return configured ? path.resolve(configured) : path.join(os.homedir(), "ctf", "traceflowStorge");
}

function storagePath(key: string): string {
  if (!/^\d+\/\d+\/\d+\/\d+-[a-f0-9]{64}$/.test(key)) throw new Error("Invalid stored file reference.");
  return path.join(sourceStorageRoot(), key);
}

function normalizedRelativePath(raw: string): string {
  const value = raw.replaceAll("\\", "/");
  const segments = value.split("/");
  if (!value || value.length > 700 || value.startsWith("/") || segments.some(segment => !segment || segment === "." || segment === ".." || /[\x00-\x1f]/.test(segment))) {
    throw new Error("Invalid file path.");
  }
  return value;
}

function textFromBytes(relativePath: string, bytes: Buffer): { content: string | null; status: SourceFile["parse_status"] } {
  const extension = path.posix.extname(relativePath).toLowerCase();
  const textExtensions = new Set([".md", ".mdx", ".txt", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yml", ".yaml", ".py", ".dart", ".java", ".kt", ".go", ".rs", ".html", ".css", ".scss", ".sql", ".sh", ".xml", ".csv", ".toml", ".swift", ".c", ".cpp", ".h", ".hpp", ".properties", ".gradle", ".gitignore"]);
  const textNames = new Set(["Dockerfile", "Makefile", "README", "LICENSE", ".gitignore"]);
  if (!textExtensions.has(extension) && !textNames.has(path.posix.basename(relativePath))) return { content: null, status: "unsupported" };
  if (bytes.length > MAX_TEXT_BYTES || bytes.includes(0)) return { content: null, status: "unsupported" };
  try {
    const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // Binary formats can contain valid UTF-8 prefixes. Do not index control-heavy payloads.
    if (/[\x01-\x08\x0e-\x1f]/.test(content)) return { content: null, status: "unsupported" };
    return { content, status: "ready" };
  } catch {
    return { content: null, status: "unsupported" };
  }
}

export function listSources(q = ""): SourceListItem[] {
  const pattern = `%${q.trim().replace(/[\\%_]/g, char => `\\${char}`)}%`;
  return all<SourceListItem>(`SELECT s.*, v.number AS version_number, v.status AS version_status,
      v.file_count, v.total_bytes,
      (SELECT status FROM source_versions lv WHERE lv.source_id=s.id ORDER BY lv.number DESC LIMIT 1) AS latest_status
    FROM sources s LEFT JOIN source_versions v ON v.id=s.current_version_id
    WHERE s.name LIKE ? ESCAPE '\\' OR EXISTS (
      SELECT 1 FROM source_files f JOIN source_versions sv ON sv.id=f.version_id
      WHERE sv.source_id=s.id AND sv.id=s.current_version_id
      AND (f.relative_path LIKE ? ESCAPE '\\' OR f.content_text LIKE ? ESCAPE '\\')
    ) ORDER BY s.updated_at DESC, s.id DESC`, pattern, pattern, pattern);
}

export function getSource(id: number): Source | undefined {
  return get<Source>("SELECT * FROM sources WHERE id=?", id);
}

export function listSourceVersions(sourceId: number): SourceVersion[] {
  return all<SourceVersion>("SELECT * FROM source_versions WHERE source_id=? ORDER BY number DESC", sourceId);
}

export function getSourceVersion(sourceId: number, versionId: number): SourceVersion | undefined {
  return get<SourceVersion>("SELECT * FROM source_versions WHERE source_id=? AND id=?", sourceId, versionId);
}

export function listSourceFiles(versionId: number): SourceFile[] {
  return all<SourceFile>("SELECT * FROM source_files WHERE version_id=? ORDER BY relative_path", versionId);
}

export function getSourceFile(id: number): SourceFile | undefined {
  return get<SourceFile>("SELECT * FROM source_files WHERE id=?", id);
}

export async function readSourceFile(file: SourceFile): Promise<Buffer> {
  return fs.readFile(storagePath(file.storage_key));
}

export async function importSource(input: {
  name: string;
  kind: Source["kind"];
  sourceId?: number;
  userId: number;
  files: ImportFile[];
}): Promise<{ sourceId: number; versionId: number; duplicate: boolean }> {
  const projectId = currentWorkspaceId();
  if (!projectId) throw new Error("Workspace not selected.");
  const name = input.name.trim();
  if (!name || name.length > 120) throw new Error("Source name must be 1–120 characters.");
  if (input.kind !== "file" && input.kind !== "folder") throw new Error("Invalid source type.");
  if (!input.files.length || input.files.length > MAX_SOURCE_FILES) throw new Error(`Choose 1–${MAX_SOURCE_FILES} files.`);
  if (input.kind === "file" && input.files.length !== 1) throw new Error("A single-file source needs exactly one file.");
  const seen = new Set<string>();
  let totalBytes = 0;
  const files = input.files.map(file => {
    const relativePath = normalizedRelativePath(file.relativePath);
    if (seen.has(relativePath)) throw new Error("Duplicate file path in selection.");
    seen.add(relativePath);
    if (file.bytes.length > MAX_SOURCE_FILE_BYTES) throw new Error(`File exceeds 10 MB: ${relativePath}`);
    totalBytes += file.bytes.length;
    return { relativePath, bytes: file.bytes, hash: sha256(file.bytes) };
  });
  if (totalBytes > MAX_SOURCE_TOTAL_BYTES) throw new Error("Selection exceeds 50 MB.");
  const manifestHash = sha256(files.map(file => `${file.relativePath}\0${file.bytes.length}\0${file.hash}`).sort().join("\n"));
  const existing = input.sourceId ? getSource(input.sourceId) : undefined;
  if (input.sourceId && !existing) throw new Error("Source not found.");
  if (existing && existing.kind !== input.kind) throw new Error("Source type cannot change.");
  if (existing?.current_version_id) {
    const current = getSourceVersion(existing.id, existing.current_version_id);
    if (current?.manifest_hash === manifestHash) return { sourceId: existing.id, versionId: current.id, duplicate: true };
  }

  const now = new Date().toISOString();
  const created = tx(() => {
    const sourceId = existing?.id ?? run(
      "INSERT INTO sources (project_id,name,kind,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?)",
      projectId, name, input.kind, input.userId, now, now,
    ).lastInsertRowid;
    const number = (get<{ n: number }>("SELECT COALESCE(MAX(number),0)+1 AS n FROM source_versions WHERE source_id=?", sourceId)?.n ?? 1);
    const versionId = run(`INSERT INTO source_versions
      (project_id,source_id,number,manifest_hash,status,file_count,total_bytes,created_by,created_at)
      VALUES (?,?,?,?, 'processing',?,?,?,?)`,
      projectId, sourceId, number, manifestHash, files.length, totalBytes, input.userId, now,
    ).lastInsertRowid;
    return { sourceId, versionId };
  });

  const stored: Array<{ relativePath: string; key: string; hash: string; bytes: Buffer }> = [];
  const versionDir = path.join(sourceStorageRoot(), String(projectId), String(created.sourceId), String(created.versionId));
  let originalsRecorded = false;
  try {
    await fs.mkdir(versionDir, { recursive: true, mode: 0o700 });
    for (const [index, file] of files.entries()) {
      const key = `${projectId}/${created.sourceId}/${created.versionId}/${index}-${file.hash}`;
      await fs.writeFile(storagePath(key), file.bytes, { flag: "wx", mode: 0o600 });
      stored.push({ relativePath: file.relativePath, key, hash: file.hash, bytes: file.bytes });
    }
    tx(() => {
      for (const file of stored) {
        run(`INSERT INTO source_files
          (project_id,version_id,relative_path,storage_key,sha256,size_bytes,parse_status,parse_error)
          VALUES (?,?,?,?,?,?,'failed','Pending processing')`, projectId, created.versionId, file.relativePath, file.key, file.hash, file.bytes.length);
      }
    });
    originalsRecorded = true;
    const parsed = stored.map(file => ({ relativePath: file.relativePath, result: textFromBytes(file.relativePath, file.bytes) }));
    tx(() => {
      for (const item of parsed) {
        run("UPDATE source_files SET content_text=?, parse_status=?, parse_error='' WHERE version_id=? AND relative_path=?", item.result.content, item.result.status, created.versionId, item.relativePath);
      }
      run("UPDATE source_versions SET status='ready', published_at=? WHERE id=?", new Date().toISOString(), created.versionId);
      publishParsedVersion(created.versionId);
      run("UPDATE sources SET current_version_id=?, name=?, updated_at=? WHERE id=?", created.versionId, name, now, created.sourceId);
    });
    return { ...created, duplicate: false };
  } catch (error) {
    if (!originalsRecorded) {
      try { await fs.rm(versionDir, { recursive: true, force: true }); } catch { /* Preserve the DB failure record. */ }
    }
    run("UPDATE source_versions SET status='failed', error=? WHERE id=?", error instanceof Error ? error.message.slice(0, 500) : "Import failed.", created.versionId);
    throw error;
  }
}

export async function reprocessSourceVersion(sourceId: number, versionId: number): Promise<void> {
  const source = getSource(sourceId);
  const version = source && getSourceVersion(sourceId, versionId);
  if (!source || !version) throw new Error("Source version not found.");
  const files = listSourceFiles(versionId);
  if (!files.length) throw new Error("This version has no stored files. Upload it again.");
  const parsed = await Promise.all(files.map(async file => ({ id: file.id, result: textFromBytes(file.relative_path, await readSourceFile(file)) })));
  tx(() => {
    for (const item of parsed) run("UPDATE source_files SET content_text=?, parse_status=?, parse_error='' WHERE id=?", item.result.content, item.result.status, item.id);
    run("UPDATE source_versions SET status='ready', error='', published_at=? WHERE id=?", new Date().toISOString(), versionId);
    publishParsedVersion(versionId);
    const current = source.current_version_id ? getSourceVersion(sourceId, source.current_version_id) : undefined;
    if (!current || version.number > current.number) run("UPDATE sources SET current_version_id=?, updated_at=? WHERE id=?", versionId, new Date().toISOString(), sourceId);
  });
}
