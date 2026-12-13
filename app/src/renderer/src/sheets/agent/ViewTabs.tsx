import { splitCards, waitingCount } from "./agentState";
import { useAgentContext } from "./AgentContext";
import { useRequests, type AgentTab } from "./requestsStore";

const TABS: [AgentTab, string][] = [["requests", "Requests"], ["agents", "Agents"]];

/** Requests | Agents, centred over the scroll: the cards of the chat, and the agents (how many need you). */
export function ViewTabs() {
  const { view } = useAgentContext();
  const tab = useRequests((s) => s.tab);
  const setTab = useRequests((s) => s.setTab);
  const waiting = waitingCount(view.agents, view.cards);
  const counts: Record<AgentTab, { text: string; warn: boolean }> = {
    requests: { text: String(splitCards(view.cards).chat.length), warn: false },
    agents: waiting ? { text: `${waiting} need${waiting === 1 ? "s" : ""} you`, warn: true } : { text: String(view.agents.length), warn: false },
  };
  const onKey = (e: React.KeyboardEvent) => {          // the arrows move between the two tabs
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const to = tab === "requests" ? "agents" : "requests";
    setTab(to);
    document.getElementById(`agent-view-${to}`)?.focus();
  };
  return (
    <div className="flex shrink-0 justify-center border-b border-border py-1.5">
      <div role="tablist" aria-label="General Agent Chat" className="flex rounded-md border border-border p-0.5">
        {TABS.map(([id, label]) => (
          <button key={id} id={`agent-view-${id}`} type="button" role="tab" aria-selected={id === tab} tabIndex={id === tab ? 0 : -1}
            onClick={() => setTab(id)} onKeyDown={onKey}
            className={`cursor-pointer rounded px-3 py-0.5 text-xs ${id === tab ? "bg-accent/15 text-bright" : "text-muted hover:text-bright"}`}>
            {label} <span className={counts[id].warn ? "text-warn" : "text-faint"}>{counts[id].text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
