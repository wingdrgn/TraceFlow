"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { redirectWithError } from "@/lib/actions";
import { requireUser } from "@/lib/auth";
import { get, run, tx } from "@/lib/db/client";
import { logAudit } from "@/lib/audit";
import { setWorkspaceSelection } from "@/lib/workspace";
import type { Project } from "@/lib/types";

export async function switchWorkspaceAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const projectId = Number(form.get("project_id"));
  if (!Number.isSafeInteger(projectId) || projectId <= 0) throw new Error("Invalid workspace.");
  const project = get<Project>(`SELECT p.* FROM projects p JOIN workspace_members m ON m.project_id=p.id
    WHERE p.id=? AND m.user_id=? AND p.status!='archived'`, projectId, user.id);
  if (!project) throw new Error("Workspace access denied.");
  await setWorkspaceSelection(user.id, project.id);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function createWorkspaceAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const key = String(form.get("key") ?? "").trim().toUpperCase();
  const name = String(form.get("name") ?? "").trim();
  const description = String(form.get("description") ?? "").trim();
  if (!/^[A-Z][A-Z0-9_-]{1,19}$/.test(key)) redirectWithError("/dashboard", "Workspace key must be 2–20 letters, digits, _ or -.");
  if (!name || name.length > 100 || description.length > 1000) redirectWithError("/dashboard", "Invalid workspace name or description.");
  if (get("SELECT id FROM projects WHERE key=?", key)) redirectWithError("/dashboard", "Workspace key already exists.");
  let projectId: number;
  try {
    projectId = tx(() => {
      const createdAt = new Date().toISOString();
      const id = run(`INSERT INTO projects (key,name,description,status,created_at) VALUES (?,?,?,'active',?)`, key, name, description, createdAt).lastInsertRowid;
      run("INSERT INTO workspace_members (project_id,user_id,role,created_at) VALUES (?,?,'manager',?)", id, user.id, createdAt);
      return id;
    });
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed: projects.key/.test(error.message)) {
      redirectWithError("/dashboard", "Workspace key already exists.");
    }
    throw error;
  }
  await setWorkspaceSelection(user.id, projectId);
  logAudit(user, "created", "workspace", projectId, `Created workspace ${key}`);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}
