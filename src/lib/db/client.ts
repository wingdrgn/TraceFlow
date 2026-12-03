import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { DB, SqlValue } from "./db-types";
import { SCHEMA_SQL } from "./schema";
import { seedDatabase } from "./seed-data";
import { currentWorkspaceId } from "@/lib/workspace";
import { SOURCE_PROCESSOR_VERSION, splitSourceText } from "@/lib/source-chunks";

/**
 * SQLite 连接层（better-sqlite3）
 * - 单例连接，dev 模式 HMR 下通过 globalThis 复用
 * - 首次打开自动建表；库为空时自动灌入示例数据（开箱即用）
 * - 用户请求通过带 Workspace 范围的查询包装与写入触发器隔离数据
 */
type GlobalDb = typeof globalThis & {
  __pocWorkflowDb?: DB;
  __traceflowWriteWorkspaceId?: number;
};

const globalDb = globalThis as GlobalDb;
const DB_SCHEMA_VERSION = 11;

export function getDbPath(): string {
  const configured = process.env.DB_PATH;
  if (configured) return path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
  return path.join(process.cwd(), "data", "app.db");
}

export function openDatabase(): DB {
  const dbPath = getDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA_SQL);
  migrateSourceProcessingColumns(db);
  addColumnIfMissing(db, "ask_turns", "agent_ref", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing(db, "ask_turns", "agent_manifest_json", "TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, "ask_turns", "requested_scope", "TEXT NOT NULL DEFAULT 'workspace'");
  addColumnIfMissing(db, "ask_turns", "resolved_route", "TEXT NOT NULL DEFAULT 'workspace'");
  addColumnIfMissing(db, "ask_turns", "route_reason", "TEXT NOT NULL DEFAULT 'Legacy Workspace answer'");
  addColumnIfMissing(db, "ask_turns", "model_status", "TEXT NOT NULL DEFAULT 'not_called'");
  addColumnIfMissing(db, "ask_turns", "graph_version", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing(db, "ask_turns", "attempt_id", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing(db, "ask_turns", "plan_json", "TEXT NOT NULL DEFAULT '{}'");
  addColumnIfMissing(db, "ask_turns", "step_claimed_at", "TEXT");
  db.prepare("UPDATE ask_turns SET model_status='succeeded' WHERE mode='llm' AND model_status='not_called'").run();
  migrateDocumentSlugConstraint(db);
  const auditColumns = db.prepare("PRAGMA table_info(audit_logs)").all() as { name: string }[];
  if (!auditColumns.some(column => column.name === "project_id")) {
    db.exec("ALTER TABLE audit_logs ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_audit_project ON audit_logs(project_id)");

  const row = db.prepare("SELECT COUNT(*) AS count FROM projects").get() as { count: number | bigint };
  if (Number(row.count) === 0) {
    seedDatabase(db);
  }
  // Existing single-project databases predate workspace membership.
  db.prepare(`INSERT OR IGNORE INTO workspace_members (project_id,user_id,role,created_at)
    SELECT p.id,u.id,CASE WHEN u.role='admin' THEN 'manager' ELSE 'member' END,?
    FROM projects p CROSS JOIN users u WHERE p.key='SHOP'`).run(new Date().toISOString());
  db.prepare("UPDATE audit_logs SET project_id=(SELECT id FROM projects WHERE key='SHOP') WHERE project_id IS NULL").run();
  backfillSourceProcessing(db);
  installWorkspaceGuards(db);
  db.pragma(`user_version = ${DB_SCHEMA_VERSION}`);
  return db;
}

function addColumnIfMissing(db: DB, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some(item => item.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function migrateSourceProcessingColumns(db: DB): void {
  addColumnIfMissing(db, "source_versions", "current_processing_run_id", "INTEGER");
  addColumnIfMissing(db, "agent_runs", "source_version_id", "INTEGER");
  addColumnIfMissing(db, "agent_runs", "processing_run_id", "INTEGER");
  addColumnIfMissing(db, "agent_runs", "processed_chunks", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "agent_runs", "total_chunks", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing(db, "agent_runs", "review_state", "TEXT NOT NULL DEFAULT 'none'");
}

function backfillSourceProcessing(db: DB): void {
  const versions = db.prepare("SELECT id, project_id, file_count FROM source_versions WHERE status='ready' AND current_processing_run_id IS NULL").all() as Array<{ id: number; project_id: number; file_count: number }>;
  if (!versions.length) return;
  const now = new Date().toISOString();
  db.exec("BEGIN");
  try {
    for (const version of versions) {
      const files = db.prepare("SELECT id, content_text, parse_status FROM source_files WHERE version_id=? ORDER BY id").all(version.id) as Array<{ id: number; content_text: string | null; parse_status: string }>;
      const parsedFiles = files.filter(file => file.parse_status === "ready" && file.content_text !== null);
      const result = db.prepare(`INSERT INTO source_processing_runs (project_id,source_version_id,processor_version,status,total_files,parsed_files,unsupported_files,created_at,finished_at)
        VALUES (?,?,?,'ready',?,?,?,?,?)`).run(version.project_id, version.id, SOURCE_PROCESSOR_VERSION, files.length, parsedFiles.length, files.length - parsedFiles.length, now, now);
      const processingId = Number(result.lastInsertRowid);
      let count = 0;
      for (const file of parsedFiles) {
        for (const chunk of splitSourceText(file.content_text ?? "")) {
          db.prepare(`INSERT INTO source_chunks (project_id,processing_run_id,source_version_id,source_file_id,ordinal,start_offset,end_offset,start_line,end_line,content_text,content_sha256)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(version.project_id, processingId, version.id, file.id, chunk.ordinal, chunk.start_offset, chunk.end_offset, chunk.start_line, chunk.end_line, chunk.content_text, chunk.content_sha256);
          count++;
        }
      }
      db.prepare("UPDATE source_processing_runs SET chunk_count=? WHERE id=?").run(count, processingId);
      db.prepare("UPDATE source_versions SET current_processing_run_id=? WHERE id=?").run(processingId, version.id);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function migrateDocumentSlugConstraint(db: DB): void {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='documents'").get() as { sql: string } | undefined;
  if (!row || !/slug\s+TEXT\s+NOT NULL\s+UNIQUE/i.test(row.sql)) return;
  db.exec("BEGIN");
  try {
    db.exec(`ALTER TABLE documents RENAME TO documents_legacy;
      CREATE TABLE documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL, slug TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'knowledge' CHECK (category IN ('pm','tech','test','knowledge')),
        content_md TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','draft')),
        version INTEGER NOT NULL DEFAULT 1,
        author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        related_requirement_id INTEGER REFERENCES requirements(id) ON DELETE SET NULL,
        related_code_module_id INTEGER REFERENCES code_modules(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        UNIQUE(project_id, slug)
      );
      INSERT INTO documents SELECT * FROM documents_legacy;
      DROP TABLE documents_legacy;
      CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);
      COMMIT`);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const PROJECT_TABLES = ["milestones", "requirements", "tasks", "code_modules", "change_requests", "test_cases", "regression_plans", "documents", "sources", "local_repository_links", "source_versions", "source_files", "source_processing_runs", "source_chunks", "agent_runs", "agent_run_events", "knowledge_facts", "knowledge_candidates", "workflow_node_events", "ask_threads", "ask_turns", "ask_events", "ba_impact_reports", "audit_logs"] as const;
const RELATED_TABLES: Record<string, [string, string]> = {
  requirement_code_links: ["requirements", "requirement_id"],
  test_case_requirement_links: ["test_cases", "test_case_id"],
  test_case_code_links: ["test_cases", "test_case_id"],
  change_code_impacts: ["change_requests", "change_request_id"],
  effort_estimates: ["change_requests", "change_request_id"],
  test_change_suggestions: ["change_requests", "change_request_id"],
  regression_plan_cases: ["regression_plans", "plan_id"],
  test_runs: ["regression_plans", "plan_id"],
};
const SECOND_RELATION: Record<string, [string, string]> = {
  requirement_code_links: ["code_modules", "code_module_id"],
  test_case_requirement_links: ["requirements", "requirement_id"],
  test_case_code_links: ["code_modules", "code_module_id"],
  change_code_impacts: ["code_modules", "code_module_id"],
  test_change_suggestions: ["test_cases", "test_case_id"],
  regression_plan_cases: ["test_cases", "test_case_id"],
  test_runs: ["test_cases", "test_case_id"],
};

function installWorkspaceGuards(db: DB): void {
  // SQLite functions run while the connection is busy; they must not query it.
  db.function("active_workspace_id", () => globalDb.__traceflowWriteWorkspaceId ?? 0);
  for (const table of PROJECT_TABLES) {
    for (const event of ["INSERT", "UPDATE", "DELETE"] as const) {
      const row = event === "DELETE" ? "OLD" : "NEW";
      const condition = event === "UPDATE"
        ? "OLD.project_id != active_workspace_id() OR NEW.project_id != active_workspace_id()"
        : `${row}.project_id != active_workspace_id()`;
      db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS guard_${table}_${event.toLowerCase()} BEFORE ${event} ON main.${table}
        WHEN ${condition} BEGIN SELECT RAISE(ABORT, 'workspace boundary'); END`);
    }
  }
  for (const [table, [parent, field]] of Object.entries(RELATED_TABLES)) {
    for (const event of ["INSERT", "UPDATE", "DELETE"] as const) {
      const row = event === "DELETE" ? "OLD" : "NEW";
      const checks = [`(SELECT project_id FROM main.${parent} WHERE id=${row}.${field}) != active_workspace_id()`];
      const secondary = SECOND_RELATION[table];
      if (secondary) checks.push(`(SELECT project_id FROM main.${secondary[0]} WHERE id=${row}.${secondary[1]}) != active_workspace_id()`);
      if (event === "UPDATE") {
        checks.push(`(SELECT project_id FROM main.${parent} WHERE id=OLD.${field}) != active_workspace_id()`);
        if (secondary) checks.push(`(SELECT project_id FROM main.${secondary[0]} WHERE id=OLD.${secondary[1]}) != active_workspace_id()`);
      }
      db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS guard_${table}_${event.toLowerCase()} BEFORE ${event} ON main.${table}
        WHEN ${checks.join(" OR ")}
        BEGIN SELECT RAISE(ABORT, 'workspace boundary'); END`);
    }
  }
}

function scopedRead(sql: string): string {
  const trimmed = sql.trimStart();
  if (!/^(SELECT|WITH)\b/i.test(trimmed)) return sql;
  const id = currentWorkspaceId();
  const ctes = [
    ...PROJECT_TABLES.map(table => `${table} AS (SELECT * FROM main.${table} WHERE project_id=${id})`),
    ...Object.entries(RELATED_TABLES).map(([table, [parent, field]]) =>
      `${table} AS (SELECT x.* FROM main.${table} x JOIN main.${parent} p ON p.id=x.${field} WHERE p.project_id=${id})`),
  ].join(",\n");
  return /^WITH\b/i.test(trimmed)
    ? sql.replace(/\bWITH\b/i, `WITH ${ctes},`)
    : `WITH ${ctes}\n${sql}`;
}

export function getDb(): DB {
  if (globalDb.__pocWorkflowDb && Number(globalDb.__pocWorkflowDb.pragma("user_version", { simple: true })) < DB_SCHEMA_VERSION) {
    closeDb();
  }
  if (!globalDb.__pocWorkflowDb) {
    globalDb.__pocWorkflowDb = openDatabase();
  }
  return globalDb.__pocWorkflowDb;
}

/** 关闭并清空单例（用于 db:reset 脚本） */
export function closeDb(): void {
  if (globalDb.__pocWorkflowDb) {
    try {
      globalDb.__pocWorkflowDb.close();
    } catch {
      // ignore
    }
    globalDb.__pocWorkflowDb = undefined;
  }
}

export function deleteDatabaseFiles(): void {
  closeDb();
  const dbPath = getDbPath();
  for (const suffix of ["", "-wal", "-shm"]) {
    const file = `${dbPath}${suffix}`;
    if (fs.existsSync(file)) fs.rmSync(file);
  }
}

export function all<T>(sql: string, ...params: SqlValue[]): T[] {
  const statement = getDb().prepare(scopedRead(sql));
  return statement.all(...params) as T[];
}

export function get<T>(sql: string, ...params: SqlValue[]): T | undefined {
  const statement = getDb().prepare(scopedRead(sql));
  return statement.get(...params) as T | undefined;
}

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export function run(sql: string, ...params: SqlValue[]): RunResult {
  globalDb.__traceflowWriteWorkspaceId = currentWorkspaceId();
  const statement = getDb().prepare(sql);
  const result = statement.run(...params);
  return {
    changes: Number(result.changes ?? 0),
    lastInsertRowid: Number(result.lastInsertRowid ?? 0),
  };
}

/** 简单事务包装：同步函数内抛错自动回滚 */
export function tx<T>(fn: () => T): T {
  const db = getDb();
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore
    }
    throw error;
  }
}

export type { DB, SqlValue };
