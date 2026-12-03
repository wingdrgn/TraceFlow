import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { currentWorkspaceId } from "@/lib/workspace";
import { logAudit } from "@/lib/audit";
import { chooseLocalDirectory, inspectLocalDirectory, listLocalDirectories, registerLocalRepository, importOrdinaryLocalFolder } from "@/lib/local-repositories";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "doc.write") || !currentWorkspaceId()) return Response.json({ error: "Permission denied." }, { status: 403 });
  try {
    return Response.json(await listLocalDirectories(new URL(request.url).searchParams.get("path") ?? ""));
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to list directories." }, { status: 400 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });
  if (!can(user, "doc.write") || !currentWorkspaceId()) return Response.json({ error: "Permission denied." }, { status: 403 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    const body = await request.json() as { directory?: unknown; name?: unknown; action?: unknown; expectedIsGit?: unknown; expectedPath?: unknown; expectedHeadCommit?: unknown };
    if (body.action === "choose") {
      const directory = await chooseLocalDirectory();
      return Response.json(directory ? await inspectLocalDirectory(directory) : { cancelled: true });
    }
    if (typeof body.directory !== "string" || body.directory.length > 1000 || typeof body.name !== "string" || body.name.length > 120) throw new Error("Invalid folder selection.");
    const status = await inspectLocalDirectory(body.directory);
    if (body.action === "inspect") return Response.json(status);
    if (body.action !== "import") throw new Error("Invalid action.");
    if (body.expectedIsGit !== status.isGit || body.expectedPath !== status.path || body.expectedHeadCommit !== status.headCommit) throw new Error("Folder changed; check again.");
    if (status.isGit) {
      const result = await registerLocalRepository({ directory: status.path, name: body.name, userId: user.id });
      if (!result.duplicate) logAudit(user, "created", "local_repository", result.sourceId, `Linked local repository ${status.name}`);
      return Response.json({ ...result, kind: "repository" });
    }
    const result = await importOrdinaryLocalFolder({ directory: status.path, name: body.name, userId: user.id });
    if (!result.duplicate) logAudit(user, "created", "source_version", result.versionId, `Imported local folder ${status.name}`);
    return Response.json({ ...result, kind: "folder" });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Import failed." }, { status: 400 });
  }
}
