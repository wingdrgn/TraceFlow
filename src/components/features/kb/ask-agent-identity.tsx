"use client";

import { BriefcaseBusiness, Sparkles, Bot } from "lucide-react";
import { askAgentPresentation } from "@/agent/presentation";
import { useI18n } from "@/components/i18n/provider";

const icons = { traceflow: Sparkles, ba: BriefcaseBusiness, agent: Bot };
const colors = {
  indigo: "bg-primary/10 text-primary",
  blue: "bg-blue-500/10 text-blue-600 dark:text-blue-300",
  gray: "bg-muted text-muted-foreground",
};

export function AskAgentIdentity({ agentRef, currentBaAgentRef, compact = false }: { agentRef: string; currentBaAgentRef: string; compact?: boolean }) {
  const { t } = useI18n();
  const presentation = askAgentPresentation(agentRef, currentBaAgentRef);
  const Icon = icons[presentation.icon];
  return <span className="inline-flex min-w-0 items-center gap-2">
    <span className={`inline-flex shrink-0 items-center justify-center rounded-lg ${compact ? "size-6" : "size-8"} ${colors[presentation.color]}`} aria-hidden="true"><Icon className={compact ? "size-3.5" : "size-4.5"} /></span>
    <span className="truncate font-medium text-foreground">{presentation.name === "TraceFlow" ? presentation.name : t(presentation.name)}</span>
  </span>;
}
