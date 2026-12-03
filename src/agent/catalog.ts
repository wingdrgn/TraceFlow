import { agentMentions, agentRegistry } from "@/agent/registry";

const agentPresentation: Record<string, { slug: string; name: string; identityLabel: string; descriptionLabel: string }> = {
  "agent.ba": {
    slug: "ba",
    name: "BA Agent",
    identityLabel: "Business analyst",
    descriptionLabel: "Read-only requirement traceability and impact scope analysis.",
  },
  "agent.requirement-traceability-analyst": {
    slug: "requirement-traceability-analyst",
    name: "Requirement Traceability Analyst",
    identityLabel: "Requirement analyst",
    descriptionLabel: "Read-only requirement traceability analysis.",
  },
};

const capabilityLabels: Record<string, string> = {
  "skill.requirement-traceability": "Requirement traceability analysis",
  "skill.requirement-change-impact": "Requirement change impact analysis",
};

export function listAgentCatalog() {
  return agentRegistry.filter((entry) => entry.kind === "agent" && entry.status === "published").map((entry) => {
    const presentation = agentPresentation[entry.id] ?? {
      slug: entry.id.replace(/^agent\./, "").replace(/[^a-z0-9-]/g, "-"),
      name: entry.id,
      identityLabel: "Agent",
      descriptionLabel: "Registered Agent",
    };
    const mentionEntry = Object.entries(agentMentions).find(([, manifest]) => manifest.agentRef === entry.assetRef);
    const manifest = mentionEntry?.[1];
    const configurationRef = manifest?.configurationRef ?? null;
    const configurationPublished = Boolean(configurationRef && agentRegistry.some((asset) => asset.kind === "configuration" && asset.assetRef === configurationRef && asset.status === "published"));
    const capabilities = (manifest?.skillRefs ?? []).filter((ref) => agentRegistry.some((asset) => asset.kind === "skill" && asset.assetRef === ref && asset.status === "published")).map((ref) => ({
      ref,
      label: capabilityLabels[ref.split("@")[0]] ?? ref,
    }));
    const tools = (manifest?.toolRefs ?? []).filter((ref) => agentRegistry.some((asset) => asset.kind === "tool" && asset.assetRef === ref && asset.status === "published"));
    return {
      ...presentation,
      agentRef: entry.assetRef,
      configurationRef,
      status: entry.status,
      askEnabled: configurationPublished && Boolean(mentionEntry),
      mention: mentionEntry ? `@${mentionEntry[0].toUpperCase()}` : null,
      capabilities,
      tools,
    };
  });
}
