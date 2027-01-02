import { useMemo } from "react";
import { useAgentContext } from "../AgentContext";
import { offered, typeView, type AgentKind } from "../agentKinds";

/** The agent types to choose from (Ally's own way first), and the one with an id (the first when it is gone). */
export function useKinds(): { kinds: AgentKind[]; kindOf(id: string): AgentKind | undefined } {
  const { view } = useAgentContext();
  return useMemo(() => {
    const kinds = offered(view.agentTypes).map((t) => typeView(t, view.maxInstructions));
    return { kinds, kindOf: (id: string) => kinds.find((k) => k.id === id) ?? kinds[0] };
  }, [view.agentTypes, view.maxInstructions]);
}
