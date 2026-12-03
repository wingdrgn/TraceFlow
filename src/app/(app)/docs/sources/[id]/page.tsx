import Link from "next/link";
import { notFound } from "next/navigation";
import { getI18n } from "@/lib/i18n/server";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { getSource, getSourceVersion, listSourceFiles, listSourceVersions } from "@/lib/source-import";
import { getCurrentProcessing } from "@/lib/source-processing";
import { getCurrentSourceBuild, listKnowledgeCandidates, listSourceBuildEvents, listSourceKnowledgeFacts } from "@/lib/agent/source-knowledge";
import { isLlmConfigured } from "@/lib/llm";
import { SourceKnowledgeBuild } from "@/components/features/kb/source-knowledge-build";
import { formatDateTime } from "@/lib/utils";
import { PageHeader, SectionCard, Alert, ActionBanner, readActionMessages, buttonStyles } from "@/components/ui";
import { reprocessSourceAction } from "../actions";
import { getLocalRepository, inspectLocalDirectory, listRepositoryFiles, readRepositoryFile } from "@/lib/local-repositories";
import { refreshLocalRepositoryAction } from "../actions";

export default async function SourcePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t, locale } = await getI18n();
  const user = await requireUser();
  const id = Number((await params).id);
  const source = Number.isSafeInteger(id) ? getSource(id) : undefined;
  if (!source) notFound();
  const query = await searchParams;
  const localRepository = getLocalRepository(id);
  if (localRepository) {
    const liveStatus = await inspectLocalDirectory(localRepository.directory_path).catch(() => null);
    let paths: string[] = [];
    let unavailable = "";
    try { paths = await listRepositoryFiles(id); } catch (error) { unavailable = error instanceof Error ? error.message : "Repository is unavailable."; }
    const selectedPath = typeof query.path === "string" && paths.includes(query.path) ? query.path : paths[0];
    let selected: Awaited<ReturnType<typeof readRepositoryFile>> | undefined;
    if (selectedPath) try {
      selected = await readRepositoryFile(id, selectedPath);
      if (typeof query.sha256 === "string" && query.sha256 !== selected.sha256) { selected = undefined; unavailable = "Source file changed since this citation was recorded."; }
    } catch { unavailable = "File is not readable as text."; }
    const lines = selected?.content.split("\n").slice(0, 4000) ?? [];
    return <div className="space-y-5">
      <PageHeader title={source.name} description={t("Git repository · files stay in their original directory")} actions={<Link href="/docs/sources" className={buttonStyles({ size: "sm" })}>{t("Back to sources")}</Link>} />
      <ActionBanner {...readActionMessages(query)} />
      {unavailable && <Alert tone="amber" title={t("Repository is unavailable.")}>{t(unavailable)}</Alert>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_270px]">
        <div className="space-y-4">
          <SectionCard title={t("Source files")} description={`${paths.length} ${t("files")}`}><div className="max-h-72 space-y-1 overflow-y-auto">{paths.slice(0, 300).map(item => <Link key={item} href={`/docs/sources/${id}?path=${encodeURIComponent(item)}`} className={`block truncate rounded-md px-2 py-1.5 font-mono text-xs hover:bg-muted ${item === selectedPath ? "bg-primary/10 text-primary" : ""}`} title={item}>{item}</Link>)}</div>{paths.length > 300 && <p className="text-xs text-muted-foreground">{t("Showing the first 300 tracked files.")}</p>}</SectionCard>
          {selected && <SectionCard title={selected.path}><div className="max-h-[720px] overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-5">{lines.map((line, index) => <div key={index} id={`L${index + 1}`} className="flex min-w-max scroll-mt-20"><a className="mr-4 w-10 shrink-0 text-right text-muted-foreground" href={`#L${index + 1}`}>{index + 1}</a><span className="whitespace-pre">{line || " "}</span></div>)}</div><p className="mt-2 break-all text-xs text-muted-foreground">SHA-256: {selected.sha256}</p></SectionCard>}
        </div>
        <SectionCard title={t("Current branch")}><div className="space-y-3 text-xs text-muted-foreground"><p className="text-sm font-medium text-foreground">{liveStatus?.isGit ? liveStatus.branch || t("Detached HEAD") : t("Repository is unavailable.")}</p>{liveStatus?.isGit && <><p className="break-all font-mono">{liveStatus.headCommit}</p><p>{t("Last checked")}: {formatDateTime(liveStatus.checkedAt, locale)}</p><p>{liveStatus.dirty ? t("Uncommitted changes") : t("Clean working tree")}</p></>}<form action={refreshLocalRepositoryAction}><input type="hidden" name="source_id" value={id} /><button className={buttonStyles({ size: "sm" })} type="submit">{t("Refresh branch")}</button></form></div></SectionCard>
      </div>
    </div>;
  }
  const versions = listSourceVersions(id);
  const requestedVersion = typeof query.version === "string" ? Number(query.version) : null;
  const version = requestedVersion ? getSourceVersion(id, requestedVersion) : (source.current_version_id ? getSourceVersion(id, source.current_version_id) : versions[0]);
  if (requestedVersion && !version) notFound();
  const files = version ? listSourceFiles(version.id) : [];
  const selectedId = typeof query.file === "string" ? Number(query.file) : null;
  const selected = files.find(file => file.id === selectedId) ?? files[0];
  const latest = versions[0];
  const previewLines = selected?.content_text?.split("\n") ?? [];
  const shownLines = previewLines.slice(0, 4000);
  const versionQuery = version ? `version=${version.id}` : "";
  const processing = version ? getCurrentProcessing(version.id) : undefined;
  const knowledgeRun = version?.id === source.current_version_id ? getCurrentSourceBuild(source.id) : undefined;
  const knowledgeEvents = knowledgeRun ? listSourceBuildEvents(knowledgeRun.id) : [];
  const knowledgeFacts = knowledgeRun ? listSourceKnowledgeFacts(knowledgeRun.id) : [];
  const knowledgeCandidates = knowledgeRun ? listKnowledgeCandidates(knowledgeRun.id) : [];

  return <div className="space-y-5">
    <PageHeader title={source.name} description={`${t(source.kind === "folder" ? "Folder snapshot" : "File source")} · ${version ? `v${version.number}` : t("No ready version")}`} actions={<>
      <Link href="/docs/sources" className={buttonStyles({ size: "sm" })}>{t("Back to sources")}</Link>
      {can(user, "doc.write") && <Link href={`/docs/sources/new?sourceId=${source.id}`} className={buttonStyles({ variant: "primary", size: "sm" })}>{t("Import new version")}</Link>}
    </>} />
    <ActionBanner {...readActionMessages(query)} />
    {query.duplicate === "1" && <Alert tone="blue" title={t("Duplicate snapshot")}>{t("No files changed; the current version was kept.")}</Alert>}
    {latest?.status === "failed" && latest.id !== source.current_version_id && <Alert tone="amber" title={t("Latest attempt failed")}>{latest.error || t("The previous version is still available.")}</Alert>}
    {version && version.status !== "ready" && <Alert tone="amber" title={t(version.status === "failed" ? "Import failed." : "Processing")}>{version.error || t("This version is not ready yet.")}</Alert>}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_270px]">
      <div className="space-y-4">
        <SectionCard title={t("Source files")} description={version ? `${version.file_count} ${t("files")} · ${(version.total_bytes / 1024 / 1024).toFixed(2)} MB` : undefined}>
          {files.length ? <div className="max-h-72 space-y-1 overflow-y-auto">{files.map(file => <Link key={file.id} href={`/docs/sources/${source.id}?version=${version?.id}&file=${file.id}`} className={`flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted ${selected?.id === file.id ? "bg-primary/10 text-primary" : ""}`}>
            <span className="min-w-0 truncate font-mono" title={file.relative_path}>{file.relative_path}</span>
            <span className="shrink-0 text-muted-foreground">{t(file.parse_status === "ready" ? "Text ready" : "Original only")}</span>
          </Link>)}</div> : <p className="text-xs text-muted-foreground">{t("No stored files for this version.")}</p>}
        </SectionCard>
        {selected && <SectionCard title={selected.relative_path} actions={<a href={`/api/sources/files/${selected.id}`} className={buttonStyles({ size: "xs" })}>{t("Download original")}</a>}>
          {selected.content_text !== null ? <div className="max-h-[720px] overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-5">
            {shownLines.map((line, index) => <div key={index} id={`L${index + 1}`} className="flex min-w-max scroll-mt-20"><a href={`/docs/sources/${source.id}?version=${version?.id}&file=${selected.id}#L${index + 1}`} className="mr-4 w-10 shrink-0 select-none text-right text-muted-foreground hover:text-primary">{index + 1}</a><span className="whitespace-pre">{line || " "}</span></div>)}
            {previewLines.length > shownLines.length && <p className="mt-3 text-muted-foreground">{t("Preview limited to 4000 lines. Download the original for the rest.")}</p>}
          </div> : <p className="text-xs text-muted-foreground">{t("This file is stored but has no text preview. Download the original to inspect it.")}</p>}
          <p className="mt-3 text-[11px] text-muted-foreground">{t("Citation")}: {source.name} / v{version?.number} / {selected.relative_path}{selected.content_text !== null ? " / L1…" : ""}</p>
        </SectionCard>}
      </div>
      <div className="space-y-4">
        {version && <SectionCard title={t("Source processing and Agent knowledge")}><SourceKnowledgeBuild sourceId={source.id} processing={processing ?? null} initialRun={knowledgeRun ?? null} initialEvents={knowledgeEvents} initialCandidates={knowledgeCandidates} canBuild={version.id === source.current_version_id && can(user, "doc.write") && can(user, "ai.ask")} modelConfigured={isLlmConfigured()} /></SectionCard>}
        {knowledgeRun && <SectionCard title={t("Knowledge facts")} description={`${knowledgeFacts.filter(item => item.status === "published").length} ${t("shown facts")}`}><div className="max-h-72 space-y-2 overflow-auto text-xs">{knowledgeFacts.map(item => <div key={item.id} className="rounded-md border border-border p-2"><strong>{item.fact}</strong><p className="text-muted-foreground">{t(item.status === "rejected" ? "Rejected" : knowledgeRun.status === "completed" ? "Published" : "Verified; awaiting run completion")}{item.reason ? ` · ${item.reason}` : ""}</p><Link href={`/docs/sources/${source.id}?version=${item.source_version_id}&file=${item.source_file_id}#L${item.line_number}`} className="text-primary hover:underline">{item.relative_path} / L{item.line_number}: {item.quote}</Link></div>)}{!knowledgeFacts.length && <p className="text-muted-foreground">{t("No knowledge has been built yet.")}</p>}</div></SectionCard>}
        <SectionCard title={t("Version history")}><div className="space-y-2">{versions.map(item => <Link key={item.id} href={`/docs/sources/${source.id}?version=${item.id}`} className={`block rounded-md border px-3 py-2 text-xs hover:bg-muted ${item.id === version?.id ? "border-primary" : "border-border"}`}>
          <span className="font-medium">v{item.number}</span><span className="ml-2 text-muted-foreground">{t(item.status === "ready" ? "Ready" : item.status === "failed" ? "Failed" : "Processing")}</span>
          <span className="mt-1 block text-muted-foreground">{formatDateTime(item.created_at, locale)}</span>
        </Link>)}</div></SectionCard>
        {version?.status === "failed" && files.length > 0 && can(user, "doc.write") && <SectionCard title={t("Retry processing")}><form action={reprocessSourceAction}>
          <input type="hidden" name="source_id" value={source.id} /><input type="hidden" name="version_id" value={version.id} />
          <button type="submit" className={buttonStyles({ variant: "primary", size: "sm" })}>{t("Retry processing")}</button>
        </form></SectionCard>}
        {version && <SectionCard title={t("Snapshot details")}><dl className="space-y-2 text-xs text-muted-foreground">
          <div><dt>{t("Created")}</dt><dd>{formatDateTime(version.created_at, locale)}</dd></div>
          <div><dt>{t("Manifest hash")}</dt><dd className="break-all font-mono">{version.manifest_hash}</dd></div>
          <div><dt>{t("Storage location")}</dt><dd>{t("Private local storage")}</dd></div>
          {versionQuery && <div><dt>{t("Stable version link")}</dt><dd className="break-all font-mono">/docs/sources/{source.id}?{versionQuery}</dd></div>}
        </dl></SectionCard>}
      </div>
    </div>
  </div>;
}
