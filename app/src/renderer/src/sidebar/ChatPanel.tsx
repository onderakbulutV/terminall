import { PlusIcon } from "../components/icons";
import { cardNeedsYou, splitCards } from "../sheets/agent/agentState";
import { openAgent } from "../sheets/agent/openAgent";
import { useAgentView } from "../sheets/agent/useAgentView";
import { AgentOffNote } from "./AgentOffNote";
import { PanelAction, PanelHeader } from "./PanelHeader";

/** General Agent Chat in the sidebar: its task cards, those waiting for you first; a click (or +, for a new request)
 *  opens the chat in the middle of the window. */
export function ChatPanel() {
  const { view } = useAgentView(2000);
  const cards = view?.enabled ? splitCards(view.cards).chat : [];
  const waiting = cards.filter(cardNeedsYou);
  const others = cards.filter((c) => !cardNeedsYou(c));

  const list = (title: string, shown: typeof cards) => shown.length > 0 && (
    <section className="mb-2">
      <p className="px-1.5 pt-1.5 pb-1 text-body font-semibold text-muted">{title}</p>
      {shown.map((c) => (
        <button key={c.id} type="button" onClick={() => openAgent("requests")} title={c.goal}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-row-hover">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-title text-text">{c.project || "No project yet"}</span>
            <span className="block truncate text-body text-muted">{c.goal}</span>
          </span>
          <span className={`shrink-0 text-body ${cardNeedsYou(c) ? "text-warn" : "text-faint"}`}>{c.state}</span>
        </button>
      ))}
    </section>
  );

  return (
    <>
      <PanelHeader title="General Agent Chat">
        <PanelAction label="New request" onClick={() => openAgent("requests")}><PlusIcon className="size-4" /></PanelAction>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {view && !view.enabled && <AgentOffNote />}
        {view?.enabled && !cards.length && (
          <p className="px-2 text-body text-muted">No task cards yet. + writes a request, and each project it names gets a card.</p>
        )}
        {list("Waiting for you", waiting)}
        {list(waiting.length ? "Others" : "Task cards", others)}
      </div>
    </>
  );
}
