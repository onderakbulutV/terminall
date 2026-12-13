import { createContext, useContext } from "react";
import type { AgentViewOn } from "@shared/agent";

/** The chat's latest view, and how to ask for it again at once (after an action). */
export interface AgentContextValue {
  view: AgentViewOn;
  reload(): Promise<void>;
}

export const AgentContext = createContext<AgentContextValue | null>(null);

/** The chat's view and reload, inside the agent sheet. */
export function useAgentContext(): AgentContextValue {
  const value = useContext(AgentContext);
  if (!value) throw new Error("useAgentContext is used outside the agent sheet");
  return value;
}
