import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { importSource, MAX_SOURCE_TOTAL_BYTES, type ImportFile } from "@/lib/source-import";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "doc.write")) return Response.json({ error: "Permission denied." }, { status: 403 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_SOURCE_TOTAL_BYTES + 5 * 1024 * 1024) return Response.json({ error: "Upload exceeds 50 MB." }, { status: 413 });
  try {
    const form = await request.formData();
    const name = String(form.get("name") ?? "");
    const kind = String(form.get("kind") ?? "") as "file" | "folder";
    const rawId = String(form.get("sourceId") ?? "");
    const sourceId = rawId ? Number(rawId) : undefined;
    if (rawId && (!Number.isSafeInteger(sourceId) || !sourceId || sourceId <= 0)) throw new Error("Invalid source ID.");
    const selected = form.getAll("files");
    const paths = form.getAll("paths");
    if (selected.length !== paths.length) throw new Error("File list is incomplete.");
    const files: ImportFile[] = await Promise.all(selected.map(async (value, index) => {
      if (!(value instanceof File) || typeof paths[index] !== "string") throw new Error("Invalid file selection.");
      return { relativePath: paths[index] as string, bytes: Buffer.from(await value.arrayBuffer()) };
    }));
    const result = await importSource({ name, kind, sourceId, userId: user.id, files });
    if (!result.duplicate) logAudit(user, "created", "source_version", result.versionId, `Imported ${kind} source: ${name}`);
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Import failed." }, { status: 400 });
  }
}
