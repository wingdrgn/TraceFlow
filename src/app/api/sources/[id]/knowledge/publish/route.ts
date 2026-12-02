import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getCurrentSourceBuild, listKnowledgeCandidates, listSourceBuildEvents, publishSourceKnowledge } from "@/lib/agent/source-knowledge";
import { logAudit } from "@/lib/audit";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "doc.write") || !can(user, "ai.ask")) return Response.json({ error: "Permission denied." }, { status: 403 });
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Invalid origin." }, { status: 403 });
  try {
    const sourceId = Number((await params).id);
    const body = await request.json() as { runId?: number; approvedIds?: number[] };
    if (!Number.isSafeInteger(sourceId) || sourceId <= 0 || !Number.isSafeInteger(body.runId) || !Array.isArray(body.approvedIds)) throw new Error("Invalid review request.");
    const current = getCurrentSourceBuild(sourceId);
    if (!current || current.id !== body.runId) return Response.json({ error: "Knowledge run not found." }, { status: 404 });
    const build = await publishSourceKnowledge(current.id, body.approvedIds);
    logAudit(user, "approved", "agent_run", build.id, `Published reviewed knowledge for source ${sourceId}`);
    return Response.json({ run: build, events: listSourceBuildEvents(build.id), candidates: listKnowledgeCandidates(build.id) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to publish knowledge." }, { status: 400 });
  }
}
