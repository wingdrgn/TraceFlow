import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Bot, GitBranch } from "lucide-react";
import { listAgentCatalog } from "@/agent/catalog";
import { PageHeader, SectionCard, Badge, Tag, buttonStyles } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";

export default async function AgentDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  await requirePermission("ai.ask");
  const { t } = await getI18n();
  const { slug } = await params;
  const agent = listAgentCatalog().find((item) => item.slug === slug);
  if (!agent) notFound();

  return <div className="space-y-5">
    <Link href="/agents" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" />{t("Back to Agents")}</Link>
    <PageHeader title={agent.name} description={t(agent.identityLabel)} actions={<Badge tone={agent.status === "published" ? "green" : "gray"} dot>{t(agent.status === "published" ? "Published" : agent.status)}</Badge>} />
    <SectionCard title={<span className="flex items-center gap-2"><span className="flex size-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-300">{agent.slug === "ba" ? <GitBranch className="size-5" /> : <Bot className="size-5" />}</span>{agent.name}</span>} description={t(agent.descriptionLabel)}>
      <div className="flex flex-wrap items-center gap-2">{agent.mention ? <Tag className="border-blue-500/20 bg-blue-500/10 font-semibold text-blue-700 dark:text-blue-300">{agent.mention}</Tag> : null}{agent.capabilities.map((capability) => <Badge key={capability.ref} tone="blue">{t(capability.label)}</Badge>)}</div>
      <div className="mt-5 grid gap-3 border-t border-border pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div><p className="text-muted-foreground">{t("Agent ID")}</p><p className="mt-1 break-all font-mono font-medium">{agent.agentRef}</p></div>
        <div><p className="text-muted-foreground">{t("Identity")}</p><p className="mt-1 font-medium">{t(agent.identityLabel)}</p></div>
        <div><p className="text-muted-foreground">{t("Registration status")}</p><p className="mt-1 font-medium">{t(agent.status === "published" ? "Published" : agent.status)}</p></div>
        <div><p className="text-muted-foreground">{t("Enablement status")}</p><p className="mt-1 font-medium">{t(agent.askEnabled ? "Enabled for Ask" : "Unavailable in Ask")}</p></div>
      </div>
      {agent.askEnabled ? <Link href="/ask" className={buttonStyles({ variant: "outline", size: "sm", className: "mt-5" })}>{t("Use in Ask")}<ArrowUpRight className="size-3.5" /></Link> : null}
    </SectionCard>
    <div className="grid gap-5 lg:grid-cols-2">
      <SectionCard title={t("Capabilities")} description={t("Enabled Skills")}><ul className="space-y-3">{agent.capabilities.map((capability) => <li key={capability.ref} className="rounded-lg border border-border bg-muted/30 px-3 py-3"><p className="text-sm font-medium">{t(capability.label)}</p><p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">{capability.ref}</p></li>)}</ul></SectionCard>
      <SectionCard title={t("Configuration")} description={<span className="break-all font-mono">{agent.configurationRef}</span>}><div className="text-xs"><p className="mb-2 font-medium">{t("Enabled Tools")}</p><div className="flex flex-wrap gap-2">{agent.tools.map((ref) => <Tag key={ref} className="max-w-full break-all whitespace-normal">{ref}</Tag>)}</div></div></SectionCard>
    </div>
    <p className="text-xs text-muted-foreground">{t("Published assets and Ask entry do not indicate live model availability.")}</p>
  </div>;
}
