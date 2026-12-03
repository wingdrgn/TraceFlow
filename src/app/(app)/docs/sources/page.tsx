import Link from "next/link";
import { getI18n } from "@/lib/i18n/server";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { listSources } from "@/lib/source-import";
import { inspectLocalDirectory, listLocalRepositories } from "@/lib/local-repositories";
import { formatDateTime } from "@/lib/utils";
import { PageHeader, TabLinks, FilterBar, SearchInput, Button, EmptyState, SectionCard, buttonStyles } from "@/components/ui";

export default async function SourcesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t, locale } = await getI18n();
  const user = await requireUser();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q : "";
  const sources = listSources(q);
  const repositories = new Map(await Promise.all(listLocalRepositories().map(async item => {
    const status = await inspectLocalDirectory(item.directory_path).catch(() => null);
    return [item.source_id, status?.isGit ? status : null] as const;
  })));
  return <div className="space-y-5">
    <PageHeader title={t("Sources and knowledge")} description={t("Import original material and maintain curated knowledge documents.")} actions={can(user, "doc.write") ? <Link href="/docs/sources/new" className={buttonStyles({ variant: "primary", size: "sm" })}>{t("Import source")}</Link> : undefined} />
    <TabLinks items={[{ label: t("Knowledge documents"), href: "/docs" }, { label: t("Imported sources"), href: "/docs/sources", active: true }]} />
    <FilterBar action="/docs/sources"><SearchInput defaultValue={q} placeholder={t("Search source content or path")} /><Button type="submit" size="sm">{t("Filter")}</Button></FilterBar>
    {!sources.length && <EmptyState title={t("No imported sources")} description={t("Choose a file or folder to create a source snapshot.")} action={can(user, "doc.write") ? <Link href="/docs/sources/new" className={buttonStyles({ variant: "primary", size: "sm" })}>{t("Import source")}</Link> : undefined} />}
    <div className="grid gap-3 lg:grid-cols-2">{sources.map(source => <SectionCard key={source.id} title={<Link href={`/docs/sources/${source.id}`} className="hover:text-primary">{source.name}</Link>} actions={<div className="flex flex-wrap items-center justify-end gap-2 text-xs"><span className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground">{repositories.has(source.id) ? t("Git repository") : t(source.kind === "folder" ? "Folder snapshot" : "File source")}</span>{repositories.has(source.id) && <span className="font-medium text-foreground">{repositories.get(source.id)?.branch || t(repositories.get(source.id) ? "Detached HEAD" : "Repository is unavailable.")}</span>}</div>}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {repositories.has(source.id) ? <time>{t("Last checked")}: {repositories.get(source.id) ? formatDateTime(repositories.get(source.id)!.checkedAt, locale) : "—"}</time> : <>
        <span>{source.version_number ? `v${source.version_number}` : t("No ready version")}</span>
        <span>{source.file_count ?? 0} {t("files")}</span>
        <span>{t(source.version_status === "ready" ? "Ready" : source.latest_status === "processing" ? "Processing" : "Failed")}</span>
        {source.latest_status === "failed" && <span className="text-rose-600">{t("Latest attempt failed")}</span>}
        <time>{formatDateTime(source.updated_at, locale)}</time>
        </>}
      </div>
    </SectionCard>)}</div>
  </div>;
}
