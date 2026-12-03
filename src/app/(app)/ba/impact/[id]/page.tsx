import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { getImpactReport } from "@/modules/requirements/impact-report";
import { readRequirementImpactEvidence } from "@/modules/requirements/impact-analysis";
import { formatDateTime } from "@/lib/utils";
import { readRepositoryFile } from "@/lib/local-repositories";

export default async function BaImpactReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { t, locale } = await getI18n();
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const saved = getImpactReport(id, user.id);
  if (!saved) notFound();
  const { report } = saved;
  let stale = report.status === "stale";
  try {
    const current = readRequirementImpactEvidence({ requirementKey: report.requirement.key, changeKey: report.change?.key, proposal: report.proposal });
    stale ||= !current || current.digest !== report.evidenceDigest;
  } catch { stale = true; }
  for (const evidence of report.evidence.filter(item => item.kind === "repository")) {
    try {
      const current = await readRepositoryFile(evidence.recordId, evidence.path[1]);
      stale ||= current.sha256 !== evidence.revision.split(":")[0];
    } catch { stale = true; }
  }
  const evidenceById = new Map(report.evidence.map(item => [item.id, item]));
  return <main className="mx-auto max-w-5xl space-y-7 p-5 sm:p-8">
    <div className="space-y-2"><Link href="/ask" className="text-sm text-primary hover:underline">{t("Back to Ask")}</Link>
      <h1 className="text-2xl font-semibold">{t("Requirement impact report")}</h1>
      <p className="text-sm text-muted-foreground"><Link href={report.requirement.url} className="text-primary hover:underline">{report.requirement.key} · {report.requirement.title}</Link>{report.change && <> · <Link href={report.change.url} className="text-primary hover:underline">{report.change.key}</Link></>} · {t("Report revision {revision}", { revision: report.revision })}</p></div>
    <section className="rounded-xl border border-border bg-card p-5 space-y-3">
      <p className="font-medium">{t(stale ? "Report evidence is stale. Rerun BA analysis." : report.status === "limited" ? "Limited analysis; semantic impact was not verified." : "Ready for human review")}</p>
      <p className="text-sm text-muted-foreground">{t("Generated at {time}", { time: formatDateTime(report.generatedAt, locale) })} · {t("Evidence items: {count}", { count: report.coverage.evidenceCount })}</p>
      <div><h2 className="text-sm font-semibold">{t(report.proposal ? "Proposed change" : "Analysis target")}</h2><p className="mt-1 whitespace-pre-wrap text-sm">{report.proposal || report.requirement.title}</p></div>
    </section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">{t(report.proposal ? "Change items" : "Analysis points")}</h2>
      {report.changeItems.length ? <ol className="space-y-2">{report.changeItems.map(item => <li key={item.id} className="rounded-lg border border-border p-3 text-sm"><strong>{item.id}</strong> · {item.text}</li>)}</ol> : <p className="text-sm text-muted-foreground">{t("No concrete change item was identified.")}</p>}</section>
    <section className="space-y-3"><h2 className="text-lg font-semibold">{t("Impact findings")}</h2>
      {report.findings.length ? <ol className="space-y-3">{report.findings.map(item => <li key={item.id} className="rounded-xl border border-border bg-card p-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span className="font-medium text-foreground">{item.id}</span><span>{t(item.dimension)}</span><span>·</span><span>{t(item.evidenceClass)}</span>{item.changeItemIds.length > 0 && <span>· {item.changeItemIds.join(", ")}</span>}</div>
        <p className="text-sm">{item.targetRef ? <Link href={item.targetRef.url} className="text-primary hover:underline">{report.evidence.find(evidence => evidence.recordId === item.targetRef?.id && evidence.kind === item.targetRef.kind)?.title ?? item.targetRef.url}</Link> : item.claim}</p>
        {item.targetRef && <p className="text-xs text-muted-foreground">{t("Relationship candidate; verify whether behavior changes.")}</p>}
        {item.path.length > 0 && <p className="text-xs text-muted-foreground">{t("Trace path")}: {item.path.join(" → ")}</p>}
        <p className="text-sm"><strong>{t("Next check")}: </strong>{t(item.verificationAction)}</p>
        <div className="flex flex-wrap gap-2">{item.evidenceIds.map(evidenceId => { const evidence = evidenceById.get(evidenceId); return evidence ? <Link key={evidenceId} href={evidence.url} className="text-xs text-primary hover:underline">[{evidenceId}] {evidence.title}</Link> : null; })}</div>
      </li>)}</ol> : <p className="text-sm text-muted-foreground">{t("No recorded links were found. This does not establish no impact.")}</p>}</section>
    <section className="rounded-xl border border-border bg-muted/20 p-5 space-y-3"><h2 className="text-lg font-semibold">{t("Evidence coverage and gaps")}</h2>
      <p className="text-sm">{t("Evidence types found")}: {report.coverage.sources.length ? report.coverage.sources.map(value => t(value)).join(", ") : t("None")}</p>
      <p className="text-sm">{t("Imported Source search")}: {t(report.coverage.searchedSources ? "Performed" : "Not searched")}</p>
      <p className="text-sm">{t("Sources not connected")}: {report.coverage.excluded.map(value => t(value)).join(", ")}</p>
      {report.coverage.unverifiedDimensions.length > 0 && <p className="text-sm">{t("Unverified dimensions")}: {report.coverage.unverifiedDimensions.map(value => t(value)).join(", ")}</p>}
      {report.coverage.truncated && <p className="text-sm">{t("Candidate limits truncated the evidence list.")}</p>}
      {report.gaps.length > 0 && <ul className="list-disc pl-5 text-sm">{report.gaps.map(gap => <li key={gap}>{t(gap)}</li>)}</ul>}
    </section>
  </main>;
}
