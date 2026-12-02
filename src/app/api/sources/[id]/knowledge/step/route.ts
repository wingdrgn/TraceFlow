import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getCurrentSourceBuild, listKnowledgeCandidates, listSourceBuildEvents, stepSourceKnowledge } from "@/lib/agent/source-knowledge";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "doc.write") || !can(user, "ai.ask")) return Response.json({ error: "Permission denied." }, { status: 403 });
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Invalid origin." }, { status: 403 });
  try {
    const sourceId = Number((await params).id);
    const body: unknown = await request.json();
    const runId = body && typeof body === "object" && "runId" in body ? Number(body.runId) : NaN;
    if (!Number.isSafeInteger(sourceId) || sourceId <= 0 || !Number.isSafeInteger(runId) || runId <= 0) throw new Error("Invalid knowledge run.");
    const current = getCurrentSourceBuild(sourceId);
    if (!current || current.id !== runId) return Response.json({ error: "Knowledge run not found." }, { status: 404 });
    const build = await stepSourceKnowledge(runId);
    return Response.json({ run: build, events: listSourceBuildEvents(runId), candidates: listKnowledgeCandidates(runId) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Knowledge step failed." }, { status: 400 });
  }
}
