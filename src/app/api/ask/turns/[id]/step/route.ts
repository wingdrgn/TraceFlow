import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { stepAskTurn } from "@/lib/ask-conversation";
import { getI18n } from "@/lib/i18n/server";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "ai.ask")) return Response.json({ error: "Permission denied." }, { status: 403 });
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ error: "Invalid question." }, { status: 400 });
  try {
    const { locale } = await getI18n();
    const turn = await stepAskTurn(id, user.id, locale);
    return Response.json({ turn }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to process question." }, { status: 400 });
  }
}
