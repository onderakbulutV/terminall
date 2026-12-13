import { useEffect } from "react";
import { pickSelected } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { freshDraft } from "../agentDraft";
import { useAgents } from "../agentsStore";
import { setListedAgents } from "../voiceFields";
import { AgentPane } from "./AgentPane";
import { AgentsSidebar } from "./AgentsSidebar";
import { AgentTypesPane } from "./AgentTypesPane";
import { NewAgentPane } from "./NewAgentPane";
import { useDescribeSettlement } from "./useDescribeSettlement";
import { useKinds } from "./useKinds";

/** The Agents tab: a sidebar with the agents (those waiting for you marked), New agent and Agent types; what you
 *  chose fills the rest. What you chose changes only when you choose, start an agent, or the one shown is removed. */
export function AgentsView() {
  const { view } = useAgentContext();
  const { kinds, kindOf } = useKinds();
  const stored = useAgents((s) => s.selected);
  const pending = useAgents((s) => s.pending);
  const hasDraft = useAgents((s) => s.draft !== null);
  const listed = pending && view.agents.some((a) => a.id === pending);
  const selected = pickSelected(stored, view.agents, view.cards, listed ? "" : pending);
  setListedAgents(view.agents.map((a) => a.id));
  useDescribeSettlement();

  useEffect(() => {
    if (!hasDraft && kinds.length) useAgents.getState().freshDraft(freshDraft(kindOf("product-manager")));
  }, [hasDraft, kinds, kindOf]);
  useEffect(() => {
    if (listed) useAgents.getState().set({ pending: "" });
    if (stored !== selected) useAgents.getState().set({ selected });
  }, [listed, stored, selected]);

  const agent = view.agents.find((a) => a.id === selected);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[15rem_1fr]">
      <AgentsSidebar selected={selected} />
      <section className="flex min-h-0 min-w-0 flex-col">
        {selected === "new" ? <NewAgentPane />
          : selected === "types" ? <AgentTypesPane />
            : agent ? <AgentPane key={agent.id} agent={agent} />
              : <p className="p-4 text-xs text-muted">Starting the agent…</p>}
      </section>
    </div>
  );
}
