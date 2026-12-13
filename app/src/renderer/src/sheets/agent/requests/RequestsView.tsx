import { useEffect } from "react";
import type { AgentCard } from "@shared/agent";
import { CloseIcon } from "../../../components/icons";
import { IconOnlyButton } from "../../../components/Button";
import { splitCards } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { TaskCard } from "../card/TaskCard";
import { chainStepsOf, chatSections, type ChatItem } from "../chains";
import { useRequests } from "../requestsStore";
import { BulkApprove } from "./BulkApprove";
import { Chain } from "./ChainList";
import { RequestComposer } from "./RequestComposer";

const cut = (text: string, n = 80) => text.slice(0, n) + (text.length > n ? "…" : "");

/** General Agent Chat: what the latest requests asked back or why they failed, then the work under way (chains and
 *  cards), scrolling above the request field; with nothing yet, only the field, in the middle. Finished work is in the sidebar's Completed section; one chosen there
 *  shows here at the top. An agent's steps are approved in the Agents tab. */
export function RequestsView() {
  const { view } = useAgentContext();
  const focus = useRequests((s) => s.focus);
  const chat = splitCards(view.cards).chat;
  const sections = chatSections(chat, view.chains);
  const notes = view.requests.slice(-3).reverse().filter((r) => r.error || r.questions.length);
  const done = sections.completed.find((i) => i.id === focus);

  useEffect(() => {                         // bring the item chosen in the sidebar into view
    if (focus) document.querySelector(`[data-chat-item="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focus]);

  const item = (i: ChatItem<AgentCard>) => i.kind === "chain"
    ? <Chain key={i.id} chain={i.chain} cards={view.cards} focused={i.id === focus} />
    : <div key={i.id} data-chat-item={i.id} className={i.id === focus ? "rounded-xl ring-1 ring-accent/60" : ""}>
        <TaskCard card={i.card} steps={chainStepsOf(i.card, view.cards)} />
      </div>;

  const pending = useRequests((s) => s.pending);
  const empty = !sections.ongoing.length && !done && !notes.length && !view.paused && !pending;
  if (empty) {                              // nothing yet: the field waits in the middle, under a question
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 overflow-y-auto px-4 pb-[10vh]">
        <h2 className="text-headline font-semibold text-bright">What do you want done?</h2>
        <RequestComposer centred />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
          {done && (
            <section aria-label="Chosen from Completed" className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-body font-semibold text-muted">Completed</span>
                <IconOnlyButton label="Close" size="sm" onClick={() => useRequests.getState().setFocus("")}><CloseIcon className="size-4" /></IconOnlyButton>
              </div>
              {item(done)}
            </section>
          )}
          {notes.map((r, i) => (
            <p key={`${r.ts}-${i}`} className={`text-body ${r.error ? "text-err" : "text-text"}`}>
              <span className="text-muted">{`${r.time} · ${cut(r.text)} — `}</span>{r.error || r.questions.join(" · ")}
            </p>
          ))}
          {view.paused && <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-body text-warn">{view.paused.reason}</p>}
          <BulkApprove cards={chat} />
          {sections.ongoing.map(item)}
          {!sections.ongoing.length && !done && <p className="text-body text-muted">Nothing under way.</p>}
        </div>
      </div>
      <RequestComposer />
    </div>
  );
}
