"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/i18n/provider";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type Inspection = { path: string; name: string; isGit: boolean; branch: string; headCommit: string; dirty: boolean; error?: string };

export function LocalFolderPicker() {
  const { t } = useI18n();
  const router = useRouter();
  const [name, setName] = useState("");
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function request(action: "choose" | "import") {
    if (action === "import" && !inspection) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/sources/local-folders", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, directory: inspection?.path, name: name.trim(), expectedIsGit: inspection?.isGit, expectedPath: inspection?.path, expectedHeadCommit: inspection?.headCommit }),
      });
      const result = await response.json() as Inspection & { sourceId?: number; duplicate?: boolean; cancelled?: boolean };
      if (!response.ok) throw new Error(result.error ?? "Import failed.");
      if (action === "choose" && !result.cancelled) {
        setInspection(result);
        setName(result.name);
      } else if (result.sourceId) {
        router.push(`/docs/sources/${result.sourceId}${result.duplicate ? "?duplicate=1" : ""}`);
        router.refresh();
      }
    } catch (failure) {
      setError(t(failure instanceof Error ? failure.message : "Import failed."));
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-4">
    <p className="text-xs text-muted-foreground">{t("Choose a directory on the TraceFlow server. Git repositories stay in place and are read when needed.")}</p>
    <Button type="button" size="sm" onClick={() => void request("choose")} disabled={busy}>{t("Choose folder")}</Button>
    {inspection && <p className="break-all rounded-md border border-border bg-muted/30 px-3 py-2 font-mono text-xs">{inspection.path}</p>}
    {inspection && <Alert tone={inspection.isGit ? "blue" : "amber"} title={t(inspection.isGit ? "Git repository detected" : "Ordinary folder detected")}>
      {inspection.isGit ? `${inspection.branch || t("Detached HEAD")} · ${inspection.headCommit.slice(0, 10)}${inspection.dirty ? ` · ${t("Uncommitted changes")}` : ""}` : t("Ordinary folders use the existing snapshot import.")}
    </Alert>}
    <label className="block space-y-1 text-xs font-medium"><span>{t("Source name")}</span><input value={name} onChange={event => setName(event.target.value)} maxLength={120} className="block h-9 w-full rounded-md border border-border bg-background px-3 text-sm" /></label>
    {error && <Alert tone="red" title={t("Import failed.")}>{t(error)}</Alert>}
    <Button type="button" variant="primary" disabled={busy || !inspection} onClick={() => void request("import")}>{t("Import source")}</Button>
  </div>;
}
