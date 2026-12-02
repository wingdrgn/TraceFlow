import Link from "next/link";
import { notFound } from "next/navigation";
import { getI18n } from "@/lib/i18n/server";
import { requirePermission } from "@/lib/auth";
import { getSource } from "@/lib/source-import";
import { SourceUpload } from "@/components/features/kb/source-upload";
import { PageHeader, SectionCard, buttonStyles } from "@/components/ui";

export default async function NewSourcePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { t } = await getI18n();
  await requirePermission("doc.write");
  const rawId = (await searchParams).sourceId;
  const source = typeof rawId === "string" ? getSource(Number(rawId)) : undefined;
  if (rawId && !source) notFound();
  return <div className="space-y-5">
    <PageHeader title={t(source ? "Import new version" : "Import source")} description={t("Choose one file or a local folder. Review the included files before importing.")} actions={<Link href={source ? `/docs/sources/${source.id}` : "/docs/sources"} className={buttonStyles({ size: "sm" })}>{t("Back to sources")}</Link>} />
    <SectionCard title={t("Source files")}><SourceUpload existing={source ? { id: source.id, name: source.name, kind: source.kind } : undefined} /></SectionCard>
  </div>;
}
