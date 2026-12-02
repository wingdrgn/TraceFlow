import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { retryAskTurn } from "@/lib/ask-conversation";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "ai.ask")) return Response.json({ error: "Permission denied." }, { status: 403 });
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ error: "Invalid question." }, { status: 400 });
  try { return Response.json({ turn: retryAskTurn(id, user.id) }, { headers: { "cache-control": "no-store" } }); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to retry question." }, { status: 400 }); }
}
