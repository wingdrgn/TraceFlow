import path from "node:path";
import { getCurrentUser } from "@/lib/auth";
import { getSourceFile, readSourceFile } from "@/lib/source-import";
import { logAudit } from "@/lib/audit";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ error: "File not found." }, { status: 404 });
  const file = getSourceFile(id);
  if (!file) return Response.json({ error: "File not found." }, { status: 404 });
  try {
    const bytes = await readSourceFile(file);
    const filename = encodeURIComponent(path.posix.basename(file.relative_path));
    logAudit(user, "exported", "source_file", file.id, `Downloaded source file: ${file.relative_path}`);
    return new Response(new Uint8Array(bytes), { headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${filename}`,
      "content-length": String(bytes.length),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    } });
  } catch {
    return Response.json({ error: "Stored file is unavailable." }, { status: 404 });
  }
}
