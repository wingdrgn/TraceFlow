import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getAskThread, listAskThreads, startAskTurn } from "@/lib/ask-conversation";
import { logAudit } from "@/lib/audit";
import type { AskScope } from "@/lib/ask-routing";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "ai.ask")) return Response.json({ error: "Permission denied." }, { status: 403 });
  const raw = new URL(request.url).searchParams.get("thread");
  if (raw) {
    const id = Number(raw);
    const detail = Number.isSafeInteger(id) && id > 0 ? getAskThread(id, user.id) : undefined;
    if (!detail) return Response.json({ error: "Conversation not found." }, { status: 404 });
    return Response.json({ ...detail, threads: listAskThreads(user.id) }, { headers: { "cache-control": "no-store" } });
  }
  return Response.json({ threads: listAskThreads(user.id) }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "ai.ask")) return Response.json({ error: "Permission denied." }, { status: 403 });
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Invalid origin." }, { status: 403 });
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || !("question" in body) || typeof body.question !== "string") throw new Error("Invalid question.");
    const threadId = "threadId" in body && body.threadId !== null ? Number(body.threadId) : undefined;
    if (threadId !== undefined && (!Number.isSafeInteger(threadId) || threadId <= 0)) throw new Error("Invalid conversation.");
    const scope = "scope" in body ? body.scope : "auto";
    if (scope !== "auto" && scope !== "general" && scope !== "workspace") throw new Error("Invalid question scope.");
    const turn = startAskTurn(body.question, user.id, threadId, scope as AskScope);
    logAudit(user, "asked", "ai", turn.id, body.question.slice(0, 200));
    return Response.json({ turn, detail: getAskThread(turn.thread_id, user.id), threads: listAskThreads(user.id) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to create question." }, { status: 400 });
  }
}
