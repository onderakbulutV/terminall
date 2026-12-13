import { useState, type ReactNode } from "react";
import type { AgentCard } from "@shared/agent";
import { ChevronIcon, PlusIcon } from "../components/icons";
import { cardNeedsYou, splitCards } from "../sheets/agent/agentState";
import { chatSections, type ChatItem, type ChatSection } from "../sheets/agent/chains";
import { openAgent } from "../sheets/agent/openAgent";
import { useRequests } from "../sheets/agent/requestsStore";
import { useAgentView } from "../sheets/agent/useAgentView";
import { activeTab, useTabs } from "../store/tabs";
import { AgentOffNote } from "./AgentOffNote";
import { PanelAction, PanelHeader } from "./PanelHeader";

const SECTIONS: [ChatSection, string][] = [["ongoing", "Ongoing"], ["completed", "Completed"]];

/** Shows a chain or card in the chat (opening a chain there too). */
function show(id: string, chain: boolean): void {
  const requests = useRequests.getState();
  requests.setFocus(id);
  if (chain) requests.setExpanded(id, true);
  openAgent("requests");
}

/** General Agent Chat in the sidebar, as a tree: Ongoing and Completed, each with its chains (their steps under them)
 *  and its cards. A click shows one in the chat; + writes a new request. */
export function ChatPanel() {
  const { view } = useAgentView(2000);
  const focus = useRequests((s) => s.focus);
  const onChat = useTabs((s) => { const t = activeTab(s); return t?.kind === "view" && t.view?.kind === "agent"; });
  const [closed, setClosed] = useState<Record<ChatSection, boolean>>({ ongoing: false, completed: true });
  const sections = view?.enabled ? chatSections(splitCards(view.cards).chat, view.chains) : null;

  return (
    <>
      <PanelHeader title="General Agent Chat">
        <PanelAction label="New request" onClick={() => { useRequests.getState().setFocus(""); openAgent("requests"); }}>
          <PlusIcon className="size-4" />
        </PanelAction>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {view && !view.enabled && <AgentOffNote />}
        {sections && SECTIONS.map(([id, title]) => (
          <section key={id} className="mb-1">
            <button type="button" aria-expanded={!closed[id]} onClick={() => setClosed({ ...closed, [id]: !closed[id] })}
              className="flex w-full cursor-pointer items-center gap-1.5 rounded-md py-1.5 pl-1.5 text-left text-title font-semibold text-bright hover:bg-row-hover">
              <ChevronIcon open={!closed[id]} className="size-3.5 text-muted" />
              {title}<span className="text-body font-normal text-faint">{sections[id].length}</span>
            </button>
            {!closed[id] && (
              <div className="mt-0.5 flex flex-col gap-px">
                {sections[id].map((item) => <Item key={item.id} item={item} active={onChat && focus === item.id} />)}
                {!sections[id].length && (
                  <p className="py-1 pl-7 text-body text-muted">{id === "ongoing" ? "Nothing under way. + writes a request." : "Nothing finished yet."}</p>
                )}
              </div>
            )}
          </section>
        ))}
      </div>
    </>
  );
}

const rowClass = (active: boolean, indent: string) =>
  `flex w-full cursor-pointer items-center gap-2.5 rounded-md py-1.5 pr-2 ${indent} text-left ${active ? "bg-accent/15" : "hover:bg-row-hover"}`;

/** A chain (folding open to its steps) or a card on its own: its name, a line about it and its state. */
function Item({ item, active }: { item: ChatItem<AgentCard>; active: boolean }) {
  const open = useRequests((s) => item.kind === "chain" && Boolean(s.expanded[item.id]));
  if (item.kind === "card") {
    return <Row onClick={() => show(item.id, false)} active={active} indent="pl-7" title={item.card.project || "No project yet"}
      line={item.card.goal} state={item.card.state} warn={cardNeedsYou(item.card)} />;
  }
  const { chain } = item;
  const waiting = chain.members.some(cardNeedsYou);
  return (
    <div>
      <div className="flex items-center">
        <button type="button" aria-label={open ? "Hide its steps" : "Show its steps"} aria-expanded={open}
          onClick={() => useRequests.getState().setExpanded(chain.id, !open)}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted hover:text-bright">
          <ChevronIcon open={open} className="size-3.5" />
        </button>
        <div className="min-w-0 flex-1">
          <Row onClick={() => show(chain.id, true)} active={active} indent="pl-1" title={chain.title}
            line={`${chain.steps} steps · ${chain.route}`} state={waiting ? "needs you" : ""} warn={waiting} />
        </div>
      </div>
      {open && chain.members.map((card) => (
        <Row key={card.id} onClick={() => show(chain.id, true)} active={false} indent="pl-12"
          title={`Step ${card.step} · ${card.project}`} line={card.state} state="" warn={cardNeedsYou(card)} />
      ))}
    </div>
  );
}

function Row({ onClick, active, indent, title, line, state, warn }: {
  onClick(): void; active: boolean; indent: string; title: string; line?: string; state: string; warn: boolean;
}): ReactNode {
  return (
    <button type="button" onClick={onClick} title={line ? `${title}\n${line}` : title} className={rowClass(active, indent)}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-title text-text">{title}</span>
        {line && <span className={`block truncate text-body ${warn && !state ? "text-warn" : "text-muted"}`}>{line}</span>}
      </span>
      {state && <span className={`shrink-0 text-body ${warn ? "text-warn" : "text-faint"}`}>{state}</span>}
    </button>
  );
}
