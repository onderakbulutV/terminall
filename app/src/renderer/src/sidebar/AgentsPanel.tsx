import type { AgentCard, AgentMission } from "@shared/agent";
import { PlusIcon } from "../components/icons";
import { navRow } from "../sheets/agent/agentState";
import { TONE_DOT } from "../sheets/agent/agents/toneDot";
import { useAgents } from "../sheets/agent/agentsStore";
import { openAgents } from "../sheets/agent/openAgent";
import { useAgentView } from "../sheets/agent/useAgentView";
import { activeTab, useTabs } from "../store/tabs";
import { AgentOffNote } from "./AgentOffNote";
import { agentMenuItems } from "../sheets/agent/agents/agentCommands";
import { PanelAction, PanelHeader } from "./PanelHeader";
import { useRowMenu } from "./SessionMenu";

/** The agents in the sidebar (those waiting for you marked), New agent at the top and Agent types at the bottom; the
 *  one chosen opens in the Agents tab, and a right click pauses, stops or removes one. */
export function AgentsPanel() {
  const { view, reload } = useAgentView(2000);
  const shown = useTabs((s) => activeTab(s));
  const selected = useAgents((s) => s.selected);
  const onAgents = shown?.kind === "view" && shown.view?.kind === "agents";
  const choose = (id: string) => {
    useAgents.getState().set({ selected: id });
    openAgents();
  };
  const row = (on: boolean) => `flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left ${on ? "bg-accent/15" : "hover:bg-row-hover"}`;

  return (
    <>
      <PanelHeader title="Agents">
        <PanelAction label="New agent" onClick={() => choose("new")}><PlusIcon className="size-4" /></PanelAction>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {view && !view.enabled && <AgentOffNote />}
        {view?.enabled && view.agents.map((a) => (
          <AgentRow key={a.id} agent={a} cards={view.cards} on={onAgents && selected === a.id} className={row(onAgents && selected === a.id)}
            choose={() => choose(a.id)} reload={reload} />
        ))}
        {view?.enabled && !view.agents.length && <p className="px-2 text-body text-muted">No agents yet. + starts one.</p>}
      </div>
      {view?.enabled && (
        <div className="border-t border-border p-1.5">
          <button type="button" onClick={() => choose("types")} aria-current={onAgents && selected === "types" ? "page" : undefined}
            className={`${row(onAgents && selected === "types")} text-title text-text`}>
            Agent types
          </button>
        </div>
      )}
    </>
  );
}

/** One agent in the list; a right click offers to pause or resume it, stop it, or remove it. */
function AgentRow({ agent: a, cards, on, className, choose, reload }: {
  agent: AgentMission; cards: AgentCard[]; on: boolean; className: string; choose(): void; reload(): Promise<void>;
}) {
  const r = navRow(a, cards);
  const { onContextMenu, menu } = useRowMenu((close) => agentMenuItems(a, reload, close));
  return (
    <>
      <button type="button" onClick={choose} onContextMenu={onContextMenu} title={`${r.name} — ${r.label}\n${r.line}`}
        aria-current={on ? "page" : undefined} className={className}>
        <span className={`size-2 shrink-0 rounded-full ${TONE_DOT[r.tone]}`} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-title text-text">{r.name}</span>
          <span className="block truncate text-body text-muted">{r.need ? r.line : `${r.label} · ${r.line}`}</span>
        </span>
        {r.need && <span className="shrink-0 rounded-full bg-warn/15 px-2 text-body text-warn">{r.label}</span>}
      </button>
      {menu}
    </>
  );
}
