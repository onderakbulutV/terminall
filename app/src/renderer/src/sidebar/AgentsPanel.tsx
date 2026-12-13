import { PlusIcon } from "../components/icons";
import { openSettings } from "../settings/openSettings";
import { navRow } from "../sheets/agent/agentState";
import { TONE_DOT } from "../sheets/agent/agents/AgentsSidebar";
import { useAgents } from "../sheets/agent/agentsStore";
import { openAgent } from "../sheets/agent/openAgent";
import { useAgentView } from "../sheets/agent/useAgentView";
import { useDashboard } from "../store/dashboard";
import { activeTab, useTabs } from "../store/tabs";
import { PanelAction, PanelHeader } from "./PanelHeader";

/** General Agent Chat in the sidebar: the task cards waiting, and the agents (those waiting for you marked). A click
 *  opens it in the middle of the window. */
export function AgentsPanel() {
  const { view } = useAgentView(2000);
  const summary = useDashboard((s) => s.state?.agent ?? null);
  const shown = useTabs((s) => activeTab(s));
  const selected = useAgents((s) => s.selected);
  const agentTabShown = shown?.kind === "view" && shown.view?.kind === "agent";

  const showAgent = (id: string) => {
    useAgents.getState().set({ selected: id });
    openAgent("agents");
  };

  return (
    <>
      <PanelHeader title="General Agent Chat">
        <PanelAction label="New agent" onClick={() => showAgent("new")}><PlusIcon className="size-4" /></PanelAction>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {view && !view.enabled && (
          <div className="px-2 text-body text-muted">
            <p>General Agent Chat is off.</p>
            <button type="button" onClick={() => openSettings("agent")} className="mt-1 cursor-pointer text-accent hover:underline">
              Turn it on in Settings
            </button>
          </div>
        )}
        {view?.enabled && (
          <>
            <button type="button" onClick={() => openAgent("requests")}
              className="mb-2 flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-left text-title text-text hover:bg-row-hover">
              <span>Requests</span>
              <span className="text-body text-muted">
                {view.cards.length} card{view.cards.length === 1 ? "" : "s"}
                {summary?.ready ? <span className="text-warn"> · {summary.ready} to approve</span> : null}
              </span>
            </button>
            <p className="px-1.5 pt-1.5 pb-1 text-body font-semibold text-muted">Agents</p>
            {view.agents.map((a) => {
              const r = navRow(a, view.cards);
              const on = agentTabShown && selected === a.id;
              return (
                <button key={a.id} type="button" onClick={() => showAgent(a.id)} title={`${r.name} — ${r.label}\n${r.line}`}
                  className={`flex w-full cursor-pointer flex-col rounded-md px-2 py-1.5 text-left ${on ? "bg-accent/15" : "hover:bg-row-hover"}`}>
                  <span className="flex w-full items-center gap-2.5 text-title">
                    <span className={`size-2 shrink-0 rounded-full ${TONE_DOT[r.tone]}`} />
                    <span className="min-w-0 flex-1 truncate text-text">{r.name}</span>
                    {r.need && <span className="shrink-0 rounded-full bg-warn/15 px-2 text-body text-warn">{r.label}</span>}
                  </span>
                  <span className="truncate pl-[18px] text-body text-muted">{r.need ? r.line : `${r.label} · ${r.line}`}</span>
                </button>
              );
            })}
            {!view.agents.length && <p className="px-2 text-body text-muted">No agents yet. + starts one.</p>}
          </>
        )}
      </div>
    </>
  );
}
