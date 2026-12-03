import Link from "next/link";
import { ArrowUpRight, Bot, GitBranch, Plus } from "lucide-react";
import { listAgentCatalog } from "@/agent/catalog";
import { PageHeader, Badge, Button, Table, TableWrap, THead, TBody, Tr, Th, Td, TableEmpty } from "@/components/ui";
import { requirePermission } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";

export default async function AgentsPage() {
  await requirePermission("ai.ask");
  const { t } = await getI18n();
  const agents = listAgentCatalog();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<><Bot className="size-3.5" /> {t("Knowledge base")}</>}
        title={t("Agent management")}
        description={t("View registered Agents, their capabilities and current configuration.")}
        actions={<div className="flex flex-col items-start gap-1 sm:items-end"><Button disabled className="gap-2"><Plus className="size-4" />{t("Create Agent")}</Button><span className="text-[11px] text-muted-foreground">{t("Agent creation is not available yet.")}</span></div>}
      />
      <TableWrap>
        <Table className="min-w-[850px]">
          <THead><Tr><Th>{t("Agent ID")}</Th><Th>{t("Identity")}</Th><Th>{t("Capabilities")}</Th><Th>{t("Enablement status")}</Th><Th className="text-right">{t("Details")}</Th></Tr></THead>
          <TBody>
            {agents.map((agent) => <Tr key={agent.agentRef}>
              <Td><Link href={`/agents/${agent.slug}`} className="group inline-flex items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-primary"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-300">{agent.slug === "ba" ? <GitBranch className="size-4.5" /> : <Bot className="size-4.5" />}</span><span><span className="block font-medium text-foreground group-hover:text-primary">{agent.name}</span><span className="font-mono text-[11px] text-muted-foreground">{agent.agentRef}</span></span></Link></Td>
              <Td><span className="font-medium">{t(agent.identityLabel)}</span>{agent.mention ? <span className="mt-1 block font-mono text-xs text-muted-foreground">{agent.mention}</span> : null}</Td>
              <Td><div className="flex max-w-sm flex-wrap gap-1.5">{agent.capabilities.map((capability) => <Badge key={capability.ref} tone="blue">{t(capability.label)}</Badge>)}</div></Td>
              <Td><Badge tone={agent.askEnabled ? "green" : "gray"} dot>{t(agent.askEnabled ? "Enabled for Ask" : "Unavailable in Ask")}</Badge></Td>
              <Td className="text-right"><Link href={`/agents/${agent.slug}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary">{t("Details")}<ArrowUpRight className="size-3.5" /></Link></Td>
            </Tr>)}
            {agents.length === 0 ? <TableEmpty colSpan={5}>{t("No registered Agents")}</TableEmpty> : null}
          </TBody>
        </Table>
      </TableWrap>
      <p className="text-xs text-muted-foreground">{t("Registered in code. This page is read-only.")} {t("Published assets and Ask entry do not indicate live model availability.")}</p>
    </div>
  );
}
