import { requirePermission } from "@/lib/auth";
import { getAskThread, listAskThreads } from "@/lib/ask-conversation";
import { isLlmConfigured } from "@/lib/llm";
import { AskPanel } from "@/components/features/kb/ask-panel";
import { baManifestRefs } from "@/agent/registry";

export default async function AskPage({ searchParams }: { searchParams: Promise<{ thread?: string }> }) {
  const user = await requirePermission("ai.ask");
  const id = Number((await searchParams).thread);
  const detail = Number.isSafeInteger(id) && id > 0 ? getAskThread(id, user.id) : undefined;
  return <div className="ask-fullscreen"><AskPanel initialThreads={listAskThreads(user.id)} initialDetail={detail ?? null} modelConfigured={isLlmConfigured()} baAgentRef={baManifestRefs.agentRef} /></div>;
}
