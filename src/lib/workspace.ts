import { createHmac, timingSafeEqual } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { all, get, getDb } from "@/lib/db/client";
import { SESSION_COOKIE } from "@/lib/session";
import type { Project, User } from "@/lib/types";

export const WORKSPACE_COOKIE = "traceflow_workspace";
const secret = process.env.SESSION_SECRET ?? "poc-workflow-local-dev-secret-please-change";

type CookieReader = { get(name: string): { value: string } | undefined };
type WorkspaceRequest = { session?: string; selection?: string };
type WorkspaceGlobal = typeof globalThis & { __traceflowWorkspaceRequest?: AsyncLocalStorage<WorkspaceRequest> };
const workspaceGlobal = globalThis as WorkspaceGlobal;
const requestContext = workspaceGlobal.__traceflowWorkspaceRequest ??= new AsyncLocalStorage<WorkspaceRequest>();

export function ensureWorkspaceRequestContext(): void {
  if (!requestContext.getStore()) requestContext.enterWith({});
}

export function setWorkspaceRequestContext(store: CookieReader): void {
  ensureWorkspaceRequestContext();
  const context = requestContext.getStore()!;
  context.session = store.get(SESSION_COOKIE)?.value;
  context.selection = store.get(WORKSPACE_COOKIE)?.value;
}

function signature(payload: string, session: string): string {
  return createHmac("sha256", secret).update(session).update(":").update(payload).digest("hex");
}

function verifiedSessionUserId(session: string | undefined): number | null {
  if (!session) return null;
  const parts = session.split(".");
  if (parts.length !== 3) return null;
  const expected = createHmac("sha256", secret).update(`${parts[0]}.${parts[1]}`).digest();
  const received = Buffer.from(parts[2], "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { sub?: string; exp?: number };
    const id = Number(payload.sub);
    return Number.isSafeInteger(id) && id > 0 && typeof payload.exp === "number" && payload.exp > Date.now() / 1000 ? id : null;
  } catch { return null; }
}

export function readWorkspaceSelection(): { userId: number; projectId: number } | null {
  const { session, selection: raw } = requestContext.getStore() ?? {};
  if (!session || !raw) return null;
  const [userText, projectText, mac] = raw.split(".");
  const userId = Number(userText);
  const projectId = Number(projectText);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(projectId) || projectId <= 0 || !mac || !/^[a-f0-9]{64}$/.test(mac)) return null;
  const expected = signature(`${userId}.${projectId}`, session);
  if (!timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  return { userId, projectId };
}

export async function setWorkspaceSelection(userId: number, projectId: number): Promise<void> {
  ensureWorkspaceRequestContext();
  const store = await cookies();
  const session = store.get(SESSION_COOKIE)?.value;
  if (!session) throw new Error("Authentication required.");
  const payload = `${userId}.${projectId}`;
  store.set(WORKSPACE_COOKIE, `${payload}.${signature(payload, session)}`, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/",
  });
  setWorkspaceRequestContext(store);
}

export function listWorkspaces(userId: number): Project[] {
  return all<Project>(`SELECT p.* FROM projects p JOIN workspace_members m ON m.project_id=p.id
    WHERE m.user_id=? AND p.status!='archived' ORDER BY p.id`, userId);
}

export function selectedWorkspace(user: User): Project | null {
  const selected = readWorkspaceSelection();
  if (selected && selected.userId === user.id) {
    const project = get<Project>(`SELECT p.* FROM projects p JOIN workspace_members m ON m.project_id=p.id
      WHERE p.id=? AND m.user_id=? AND p.status!='archived'`, selected.projectId, user.id);
    if (project) return project;
  }
  return listWorkspaces(user.id)[0] ?? null;
}

export function currentWorkspaceId(): number {
  const sessionUserId = verifiedSessionUserId(requestContext.getStore()?.session);
  if (!sessionUserId) return 0;
  const selected = readWorkspaceSelection();
  if (selected && selected.userId === sessionUserId) {
    const member = getDb().prepare(`SELECT p.id FROM projects p JOIN workspace_members m ON m.project_id=p.id
      WHERE p.id=? AND m.user_id=? AND p.status!='archived'`).get(selected.projectId, selected.userId) as { id: number } | undefined;
    if (member) return member.id;
  }
  if (sessionUserId) {
    return (getDb().prepare(`SELECT p.id FROM projects p JOIN workspace_members m ON m.project_id=p.id
      WHERE m.user_id=? AND p.status!='archived' ORDER BY p.id LIMIT 1`).get(sessionUserId) as { id: number } | undefined)?.id ?? 0;
  }
  return 0;
}
