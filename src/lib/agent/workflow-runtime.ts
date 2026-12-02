import fs from "node:fs";
import path from "node:path";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { all, getDbPath, run } from "@/lib/db/client";
import { currentWorkspaceId } from "@/lib/workspace";

export interface WorkflowNodeEvent {
  id: number; node: string; input_scope_json: string; model_output: string; tool_result_json: string; created_at: string;
}

export function checkpointSaver(): SqliteSaver {
  const file = path.join(path.dirname(getDbPath()), "agent-checkpoints.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return SqliteSaver.fromConnString(file);
}

export function workflowThread(kind: "source" | "ask", id: number, suffix = ""): string {
  return `${currentWorkspaceId()}:${kind}:${id}${suffix}`;
}

export function recordNode(workflow: "source" | "ask", runId: number, node: string, input: unknown, modelOutput: string, result: unknown): void {
  run(`INSERT INTO workflow_node_events(project_id,workflow,run_id,node,input_scope_json,model_output,tool_result_json,created_at)
    VALUES (?,?,?,?,?,?,?,?)`, currentWorkspaceId(), workflow, runId, node,
    JSON.stringify(input), modelOutput, JSON.stringify(result), new Date().toISOString());
}

export function listWorkflowNodes(workflow: "source" | "ask", runId: number): WorkflowNodeEvent[] {
  return all<WorkflowNodeEvent>(`SELECT id,node,input_scope_json,model_output,tool_result_json,created_at
    FROM workflow_node_events WHERE workflow=? AND run_id=? ORDER BY id`, workflow, runId);
}
