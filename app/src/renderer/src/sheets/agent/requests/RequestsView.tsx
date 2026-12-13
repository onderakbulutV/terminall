import { splitCards } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { TaskCard } from "../card/TaskCard";
import { chainStepsOf, groupChains } from "../chains";
import { BulkApprove } from "./BulkApprove";
import { ChainList } from "./ChainList";
import { RequestComposer } from "./RequestComposer";

const cut = (text: string, n = 80) => text.slice(0, n) + (text.length > n ? "…" : "");

/** The Requests tab: what the latest requests asked back or why they failed, a chain under way, the cards to approve
 *  and the chains, scrolling above the request field. An agent's steps are approved in the Agents tab. */
export function RequestsView() {
  const { view } = useAgentContext();
  const chat = splitCards(view.cards).chat;
  const groups = groupChains(chat, view.chains);
  const notes = view.requests.slice(-3).reverse().filter((r) => r.error || r.questions.length);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
       <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        {notes.map((r, i) => (
          <p key={`${r.ts}-${i}`} className={`text-body ${r.error ? "text-err" : "text-text"}`}>
            <span className="text-muted">{`${r.time} · ${cut(r.text)} — `}</span>{r.error || r.questions.join(" · ")}
          </p>
        ))}
        {view.paused && <p className="rounded-md border border-warn/40 bg-warn/10 px-3 py-1.5 text-body text-warn">{view.paused.reason}</p>}
        <BulkApprove cards={chat} />
        <ChainList chains={groups.chains} cards={view.cards} />
        {groups.standalone.map((c) => <TaskCard key={c.id} card={c} steps={chainStepsOf(c, view.cards)} />)}
        {!chat.length && <p className="text-body text-muted">No task cards yet — write a request below.</p>}
       </div>
      </div>
      <RequestComposer />
    </div>
  );
}
