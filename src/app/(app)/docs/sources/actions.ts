"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { redirectWithError, redirectWithSuccess } from "@/lib/actions";
import { logAudit } from "@/lib/audit";
import { reprocessSourceVersion } from "@/lib/source-import";

export async function reprocessSourceAction(form: FormData): Promise<void> {
  const user = await requirePermission("doc.write");
  const sourceId = Number(form.get("source_id"));
  const versionId = Number(form.get("version_id"));
  if (!Number.isSafeInteger(sourceId) || sourceId <= 0 || !Number.isSafeInteger(versionId) || versionId <= 0) {
    redirectWithError("/docs/sources", "Invalid source version.");
  }
  const back = `/docs/sources/${sourceId}?version=${versionId}`;
  try {
    await reprocessSourceVersion(sourceId, versionId);
  } catch (error) {
    redirectWithError(back, error instanceof Error ? error.message : "Reprocessing failed.");
  }
  logAudit(user, "updated", "source_version", versionId, `Reprocessed source version ${versionId}`);
  revalidatePath("/docs/sources", "layout");
  redirectWithSuccess(back, "Source reprocessed.");
}
