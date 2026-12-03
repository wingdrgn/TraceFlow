"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { LocalFolderPicker } from "@/components/features/kb/local-folder-picker";

type Selection = { file: File; path: string; include: boolean };
type SourceKind = "file" | "folder";

function defaultIncluded(relativePath: string): boolean {
  const segments = relativePath.split("/");
  const basename = segments.at(-1) ?? "";
  return !segments.some(segment => ["node_modules", ".git", ".next", "dist", "build"].includes(segment))
    && basename !== ".env" && !basename.startsWith(".env.");
}

export function SourceUpload({ existing }: { existing?: { id: number; name: string; kind: SourceKind } }) {
  const { t } = useI18n();
  const router = useRouter();
  const [kind, setKind] = useState<SourceKind>(existing?.kind ?? "file");
  const [name, setName] = useState(existing?.name ?? "");
  const [selection, setSelection] = useState<Selection[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  function pick(files: FileList | null, nextKind: SourceKind) {
    if (!files) return;
    const rows = Array.from(files).map(file => {
      const path = nextKind === "folder" ? ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name) : file.name;
      return { file, path, include: defaultIncluded(path) };
    });
    setSelection(rows);
    setError("");
    if (!existing && rows[0]) setName(nextKind === "folder" ? rows[0].path.split("/")[0] : rows[0].file.name);
  }

  function submit() {
    const included = selection.filter(row => row.include);
    if (!included.length || !name.trim()) { setError(t("Choose files and enter a source name.")); return; }
    if (included.length > 500 || included.some(row => row.file.size > 10 * 1024 * 1024) || included.reduce((sum, row) => sum + row.file.size, 0) > 50 * 1024 * 1024) {
      setError(t("Limit: 500 files, 10 MB per file, 50 MB total.")); return;
    }
    const form = new FormData();
    form.set("name", name.trim());
    form.set("kind", kind);
    if (existing) form.set("sourceId", String(existing.id));
    for (const row of included) { form.append("files", row.file); form.append("paths", row.path); }
    setBusy(true);
    setProgress(0);
    setError("");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/sources/import");
    xhr.upload.onprogress = event => { if (event.lengthComputable) setProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onerror = () => { setBusy(false); setError(t("Upload failed. Please try again.")); };
    xhr.onload = () => {
      setBusy(false);
      let result: { sourceId?: number; versionId?: number; duplicate?: boolean; error?: string };
      try { result = JSON.parse(xhr.responseText); } catch { setError(t("Unexpected server response.")); return; }
      if (xhr.status < 200 || xhr.status >= 300 || !result.sourceId) { setError(t(result.error ?? "Import failed.")); return; }
      router.push(`/docs/sources/${result.sourceId}${result.duplicate ? "?duplicate=1" : ""}`);
      router.refresh();
    };
    xhr.send(form);
  }

  const included = selection.filter(row => row.include);
  const totalBytes = included.reduce((sum, row) => sum + row.file.size, 0);
  if (kind === "folder" && !existing) return <div className="space-y-5">
    <div className="flex gap-2">
      <Button type="button" variant="outline" onClick={() => { setKind("file"); setSelection([]); }}>{t("Single file")}</Button>
      <Button type="button" variant="primary">{t("Local folder")}</Button>
    </div>
    <LocalFolderPicker />
  </div>;
  return <div className="space-y-5">
    {!existing && <div className="flex gap-2">
      <Button type="button" variant={kind === "file" ? "primary" : "outline"} onClick={() => { setKind("file"); setSelection([]); }}>{t("Single file")}</Button>
      <Button type="button" variant={kind === "folder" ? "primary" : "outline"} onClick={() => { setKind("folder"); setSelection([]); }}>{t("Local folder")}</Button>
    </div>}
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <label className="space-y-1 text-xs font-medium"><span>{t("Source name")}</span><input value={name} onChange={event => setName(event.target.value)} maxLength={120} className="block h-9 w-full rounded-md border border-border bg-background px-3 text-sm" /></label>
      <label className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-border bg-card px-4 text-sm hover:bg-muted">
        {t(kind === "folder" ? "Choose folder" : "Choose file")}
        <input type="file" className="sr-only" multiple={kind === "folder"} ref={node => { if (node) { if (kind === "folder") node.setAttribute("webkitdirectory", ""); else node.removeAttribute("webkitdirectory"); } }} onChange={event => pick(event.currentTarget.files, kind)} />
      </label>
    </div>
    <p className="text-xs text-muted-foreground">{t("Original files will be stored on this computer. Text and code files can be previewed; binary files remain downloadable.")}</p>
    {selection.length > 0 && <div className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3 text-xs font-medium"><span>{t("Selected files")}: {included.length}/{selection.length}</span><span>{(totalBytes / 1024 / 1024).toFixed(2)} MB</span></div>
      <div className="max-h-72 overflow-y-auto divide-y divide-border">
        {selection.map((row, index) => <label key={`${row.path}-${index}`} className="flex items-center gap-3 px-4 py-2 text-xs hover:bg-muted/50">
          <input type="checkbox" checked={row.include} onChange={event => setSelection(previous => previous.map((item, i) => i === index ? { ...item, include: event.target.checked } : item))} />
          <span className="min-w-0 flex-1 truncate font-mono" title={row.path}>{row.path}</span>
          <span className="text-muted-foreground">{(row.file.size / 1024).toFixed(1)} KB</span>
          {!defaultIncluded(row.path) && <span className="text-amber-600">{t("Excluded by default")}</span>}
        </label>)}
      </div>
    </div>}
    {error && <Alert tone="red" title={t("Import failed.")}>{error}</Alert>}
    {busy && <div className="space-y-1 text-xs text-muted-foreground"><span>{progress < 100 ? t("Uploading") : t("Processing")}: {progress}%</span><div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${progress}%` }} /></div></div>}
    <Button type="button" variant="primary" disabled={busy || !included.length} onClick={submit}>{t(existing ? "Import new version" : "Import source")}</Button>
  </div>;
}
