import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { promises as fs } from "node:fs";
import { constants } from "node:fs";
import path from "node:path";
import { all, get, run, tx } from "@/lib/db/client";
import { currentWorkspaceId } from "@/lib/workspace";
import { importSource, type ImportFile } from "@/lib/source-import";

const execute = promisify(execFile);
const excluded = new Set([".git", "node_modules", ".next", "dist", "build"]);
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

export interface LocalRepository {
  source_id: number;
  name: string;
  directory_path: string;
  branch: string;
  head_commit: string;
  dirty: number;
  checked_at: string;
}

export interface RepositoryStatus {
  path: string;
  name: string;
  isGit: boolean;
  branch: string;
  headCommit: string;
  dirty: boolean;
  checkedAt: string;
}

function within(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

async function allowedRoots(): Promise<string[]> {
  const configured = process.env.TRACEFLOW_LOCAL_SOURCE_ROOTS;
  const candidates = configured ? configured.split(path.delimiter).filter(Boolean) : [path.dirname(process.cwd())];
  const roots = await Promise.all(candidates.map(item => fs.realpath(path.resolve(item)).catch(() => null)));
  return [...new Set(roots.filter((item): item is string => item !== null))];
}

export async function resolveLocalDirectory(input: string): Promise<string> {
  if (!path.isAbsolute(input) || input.includes("\0")) throw new Error("Choose a local directory.");
  const target = await fs.realpath(input);
  const stat = await fs.stat(target);
  if (!stat.isDirectory()) throw new Error("Choose a local directory.");
  const roots = await allowedRoots();
  if (!roots.some(root => within(root, target))) throw new Error("Directory is outside the allowed roots.");
  return target;
}

export async function chooseLocalDirectory(): Promise<string | null> {
  if (process.platform !== "darwin") throw new Error("System folder selection is available only on macOS.");
  let selected: string;
  try {
    const { stdout } = await execute("osascript", ["-e", 'POSIX path of (choose folder with prompt "TraceFlow")'], {
      timeout: 300_000,
      maxBuffer: 16 * 1024,
    });
    selected = stdout.trim();
  } catch (error) {
    if (error instanceof Error && error.message.includes("(-128)")) return null;
    throw new Error("Unable to open the system folder picker.");
  }
  return resolveLocalDirectory(selected);
}

async function git(directory: string, args: string[]): Promise<string> {
  const { stdout } = await execute("git", ["-C", directory, ...args], {
    timeout: 10_000,
    maxBuffer: 2 * 1024 * 1024,
    env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

export async function inspectLocalDirectory(input: string): Promise<RepositoryStatus> {
  const directory = await resolveLocalDirectory(input);
  const checkedAt = new Date().toISOString();
  const marker = await fs.lstat(path.join(directory, ".git")).then(() => true).catch(() => false);
  let isGit = false;
  let branch = "";
  let headCommit = "";
  let dirty = false;
  try {
    const inside = (await git(directory, ["rev-parse", "--is-inside-work-tree"])).trim() === "true";
    const top = await fs.realpath((await git(directory, ["rev-parse", "--show-toplevel"])).trim());
    if (inside && top !== directory) throw new Error("Choose the Git repository root.");
    isGit = inside;
    if (isGit) {
      branch = (await git(directory, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => "")).trim();
      headCommit = (await git(directory, ["rev-parse", "--verify", "HEAD"]).catch(() => "")).trim();
      dirty = (await git(directory, ["status", "--porcelain", "--untracked-files=no"])).length > 0;
    }
  } catch (error) {
    if (marker || error instanceof Error && error.message === "Choose the Git repository root.") throw error;
    isGit = false;
  }
  return { path: directory, name: path.basename(directory), isGit, branch, headCommit, dirty, checkedAt };
}

export async function listLocalDirectories(input = ""): Promise<{ roots: string[]; path: string; directories: string[] }> {
  const roots = await allowedRoots();
  if (!input) return { roots, path: "", directories: roots };
  const directory = await resolveLocalDirectory(input);
  const entries = await fs.readdir(directory, { withFileTypes: true });
  return { roots, path: directory, directories: entries.filter(item => item.isDirectory() && !excluded.has(item.name) && !item.name.startsWith("."))
    .slice(0, 200).map(item => path.join(directory, item.name)).sort() };
}

export function getLocalRepository(sourceId: number): LocalRepository | undefined {
  return get<LocalRepository>(`SELECT l.source_id,s.name,l.directory_path,l.branch,l.head_commit,l.dirty,l.checked_at
    FROM local_repository_links l JOIN sources s ON s.id=l.source_id WHERE l.source_id=?`, sourceId);
}

export function listLocalRepositories(): LocalRepository[] {
  return all<LocalRepository>(`SELECT l.source_id,s.name,l.directory_path,l.branch,l.head_commit,l.dirty,l.checked_at
    FROM local_repository_links l JOIN sources s ON s.id=l.source_id ORDER BY s.updated_at DESC`);
}

export async function refreshLocalRepository(sourceId: number): Promise<RepositoryStatus> {
  const repository = getLocalRepository(sourceId);
  if (!repository) throw new Error("Repository not found.");
  const status = await inspectLocalDirectory(repository.directory_path);
  if (!status.isGit) throw new Error("Repository is unavailable.");
  run("UPDATE local_repository_links SET branch=?,head_commit=?,dirty=?,checked_at=? WHERE source_id=?",
    status.branch, status.headCommit, Number(status.dirty), status.checkedAt, sourceId);
  return status;
}

export async function registerLocalRepository(input: { directory: string; name: string; userId: number }): Promise<{ sourceId: number; duplicate: boolean }> {
  const status = await inspectLocalDirectory(input.directory);
  if (!status.isGit) throw new Error("Selected folder is not a Git repository.");
  const projectId = currentWorkspaceId();
  if (!projectId) throw new Error("Workspace not selected.");
  const name = input.name.trim() || status.name;
  if (name.length > 120) throw new Error("Source name must be 1–120 characters.");
  const existing = get<{ source_id: number }>("SELECT source_id FROM local_repository_links WHERE directory_path=?", status.path);
  if (existing) return { sourceId: existing.source_id, duplicate: true };
  const sourceId = tx(() => {
    const created = run("INSERT INTO sources (project_id,name,kind,created_by,created_at,updated_at) VALUES (?,?, 'folder',?,?,?)",
      projectId, name, input.userId, status.checkedAt, status.checkedAt).lastInsertRowid;
    run(`INSERT INTO local_repository_links
      (project_id,source_id,directory_path,branch,head_commit,dirty,checked_at,created_at) VALUES (?,?,?,?,?,?,?,?)`,
    projectId, created, status.path, status.branch, status.headCommit, Number(status.dirty), status.checkedAt, status.checkedAt);
    return created;
  });
  return { sourceId, duplicate: false };
}

function included(relativePath: string): boolean {
  const segments = relativePath.split(path.sep);
  const basename = segments.at(-1) ?? "";
  return !segments.some(segment => excluded.has(segment)) && basename !== ".env" && !basename.startsWith(".env.");
}

export async function importOrdinaryLocalFolder(input: { directory: string; name: string; userId: number }): Promise<{ sourceId: number; versionId: number; duplicate: boolean }> {
  const directory = await resolveLocalDirectory(input.directory);
  const files: ImportFile[] = [];
  let total = 0;
  async function visit(current: string): Promise<void> {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const item of entries) {
      const absolute = path.join(current, item.name);
      const relativePath = path.relative(directory, absolute);
      if (!included(relativePath) || item.isSymbolicLink()) continue;
      if (item.isDirectory()) { await visit(absolute); continue; }
      if (!item.isFile()) continue;
      const stat = await fs.stat(absolute);
      if (stat.size > 10 * 1024 * 1024) throw new Error("File exceeds 10 MB.");
      total += stat.size;
      if (files.length >= 500 || total > 50 * 1024 * 1024) throw new Error("Limit: 500 files, 10 MB per file, 50 MB total.");
      files.push({ relativePath: relativePath.split(path.sep).join("/"), bytes: await fs.readFile(absolute) });
    }
  }
  await visit(directory);
  return importSource({ name: input.name.trim() || path.basename(directory), kind: "folder", userId: input.userId, files });
}

export async function listRepositoryFiles(sourceId: number): Promise<string[]> {
  const repository = getLocalRepository(sourceId);
  if (!repository) throw new Error("Repository not found.");
  const status = await inspectLocalDirectory(repository.directory_path);
  if (!status.isGit) throw new Error("Repository is unavailable.");
  const files = (await git(status.path, ["ls-files", "-z"])).split("\0").filter(Boolean);
  return files.filter(item => included(item) && !path.isAbsolute(item) && !item.split("/").includes(".."));
}

export async function readRepositoryFile(sourceId: number, relativePath: string): Promise<{ content: string; sha256: string; path: string; checkedAt: string; branch: string; headCommit: string; dirty: boolean }> {
  if (!relativePath || path.isAbsolute(relativePath) || relativePath.includes("\0") || relativePath.split("/").some(item => item === ".." || item === ".") || !included(relativePath)) {
    throw new Error("Invalid repository file path.");
  }
  const repository = getLocalRepository(sourceId);
  if (!repository) throw new Error("Repository not found.");
  const status = await inspectLocalDirectory(repository.directory_path);
  if (!status.isGit) throw new Error("Repository is unavailable.");
  const tracked = await git(status.path, ["ls-files", "--error-unmatch", "-z", "--", relativePath]).catch(() => "");
  if (!tracked.split("\0").includes(relativePath)) throw new Error("File is not tracked by Git.");
  const absolute = path.join(status.path, relativePath);
  const canonical = await fs.realpath(absolute);
  if (!within(status.path, canonical) || canonical !== absolute) throw new Error("File path is not allowed.");
  const stat = await fs.lstat(absolute);
  if (!stat.isFile() || stat.size > MAX_TEXT_BYTES) throw new Error("File is not readable as text.");
  const handle = await fs.open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
  let bytes: Buffer;
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.size > MAX_TEXT_BYTES || opened.ino !== stat.ino || opened.dev !== stat.dev) throw new Error("File is not readable as text.");
    bytes = await handle.readFile();
  } finally {
    await handle.close();
  }
  if (bytes.length > MAX_TEXT_BYTES || bytes.includes(0)) throw new Error("File is not readable as text.");
  const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return { content, sha256: createHash("sha256").update(bytes).digest("hex"), path: relativePath,
    checkedAt: new Date().toISOString(), branch: status.branch, headCommit: status.headCommit, dirty: status.dirty };
}
