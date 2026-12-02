import { all, get, run } from "@/lib/db/client";
import { SOURCE_PROCESSOR_VERSION, splitSourceText } from "@/lib/source-chunks";
import { currentWorkspaceId } from "@/lib/workspace";
import type { SourceFile, SourceVersion } from "@/lib/source-import";

export interface SourceProcessingRun {
  id: number;
  project_id: number;
  source_version_id: number;
  processor_version: string;
  status: "processing" | "ready" | "failed";
  total_files: number;
  parsed_files: number;
  unsupported_files: number;
  chunk_count: number;
  error: string;
  created_at: string;
  finished_at: string | null;
}

export interface SourceChunk {
  id: number;
  project_id: number;
  processing_run_id: number;
  source_version_id: number;
  source_file_id: number;
  ordinal: number;
  start_offset: number;
  end_offset: number;
  start_line: number;
  end_line: number;
  content_text: string;
  content_sha256: string;
}

/** Called inside the import/reprocess transaction after file text has been saved. */
export function publishParsedVersion(versionId: number): SourceProcessingRun {
  const projectId = currentWorkspaceId();
  const version = get<SourceVersion>("SELECT * FROM source_versions WHERE id=?", versionId);
  if (!projectId || !version) throw new Error("Source version not found.");
  const files = all<SourceFile>("SELECT * FROM source_files WHERE version_id=? ORDER BY id", versionId);
  const parsed = files.filter(file => file.parse_status === "ready" && file.content_text !== null);
  const now = new Date().toISOString();
  const runId = run(`INSERT INTO source_processing_runs
    (project_id,source_version_id,processor_version,status,total_files,parsed_files,unsupported_files,created_at,finished_at)
    VALUES (?,?,?,'ready',?,?,?,?,?)`, projectId, versionId, SOURCE_PROCESSOR_VERSION, files.length, parsed.length, files.length - parsed.length, now, now).lastInsertRowid;
  let chunkCount = 0;
  for (const file of parsed) {
    for (const chunk of splitSourceText(file.content_text ?? "")) {
      run(`INSERT INTO source_chunks
        (project_id,processing_run_id,source_version_id,source_file_id,ordinal,start_offset,end_offset,start_line,end_line,content_text,content_sha256)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, projectId, runId, versionId, file.id, chunk.ordinal, chunk.start_offset, chunk.end_offset, chunk.start_line, chunk.end_line, chunk.content_text, chunk.content_sha256);
      chunkCount++;
    }
  }
  run("UPDATE source_processing_runs SET chunk_count=? WHERE id=?", chunkCount, runId);
  run("UPDATE source_versions SET current_processing_run_id=? WHERE id=?", runId, versionId);
  return get<SourceProcessingRun>("SELECT * FROM source_processing_runs WHERE id=?", runId)!;
}

export function getCurrentProcessing(versionId: number): SourceProcessingRun | undefined {
  return get<SourceProcessingRun>(`SELECT p.* FROM source_processing_runs p
    JOIN source_versions v ON v.current_processing_run_id=p.id AND v.id=p.source_version_id
    WHERE v.id=? AND p.status='ready'`, versionId);
}

export function listProcessingChunks(processingRunId: number): SourceChunk[] {
  return all<SourceChunk>("SELECT * FROM source_chunks WHERE processing_run_id=? ORDER BY id", processingRunId);
}
