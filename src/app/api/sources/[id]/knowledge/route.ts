import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getCurrentSourceBuild, listKnowledgeCandidates, listSourceBuildEvents, startSourceKnowledge } from "@/lib/agent/source-knowledge";
import { logAudit } from "@/lib/audit";

export const runtime = "nodejs";

function sourceIdOf(raw: string): number {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid source ID.");
  return id;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "ai.ask")) return Response.json({ error: "Permission denied." }, { status: 403 });
  try {
    const build = getCurrentSourceBuild(sourceIdOf((await params).id));
    return Response.json({ run: build ?? null, events: build ? listSourceBuildEvents(build.id) : [], candidates: build ? listKnowledgeCandidates(build.id) : [] }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to read knowledge build." }, { status: 400 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "doc.write") || !can(user, "ai.ask")) return Response.json({ error: "Permission denied." }, { status: 403 });
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Invalid origin." }, { status: 403 });
  try {
    const sourceId = sourceIdOf((await params).id);
    const previous = getCurrentSourceBuild(sourceId);
    const build = startSourceKnowledge(sourceId, user.id);
    if (!previous) logAudit(user, "generated", "agent_run", build.id, `Started knowledge build for source ${sourceId}`);
    return Response.json({ run: build, events: listSourceBuildEvents(build.id), candidates: listKnowledgeCandidates(build.id) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to start knowledge build." }, { status: 400 });
  }
}
