export type AskAgentPresentation = {
  name: string;
  icon: "traceflow" | "ba" | "agent";
  color: "indigo" | "blue" | "gray";
};

export const traceFlowPresentation: AskAgentPresentation = {
  name: "TraceFlow",
  icon: "traceflow",
  color: "indigo",
};

export function askAgentPresentation(agentRef: string, currentBaAgentRef: string): AskAgentPresentation {
  if (!agentRef) return traceFlowPresentation;
  return agentRef === currentBaAgentRef ? { name: "BA Agent", icon: "ba", color: "blue" } : { name: "Agent", icon: "agent", color: "gray" };
}
