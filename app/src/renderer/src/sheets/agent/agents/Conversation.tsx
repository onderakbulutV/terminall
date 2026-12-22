import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AgentMessage, AgentMission } from "@shared/agent";
import { bubbleFor, newMessages, stepState, talkItems, unseenOf } from "../agentTalk";
import { useAgents } from "../agentsStore";
import { Icon } from "../ui";
import { MessageBubble } from "./MessageBubble";
import { StepList } from "./StepList";

/** The conversation, newest at the bottom, a divider at each round, and a "thinking" row while it plans. It stays at
 *  its newest message while you are there, also when the dock grows or shrinks; scrolled up, new messages are counted
 *  on a button that takes you back. Routine messages show only with All messages. */
export function Conversation({ agent, labels }: { agent: AgentMission; labels: Record<string, string> }) {
  const showAll = useAgents((s) => Boolean(s.showAll[agent.id]));
  const scroller = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const shown = useRef<Set<string> | null>(null);
  const [unseen, setUnseen] = useState(0);
  const [away, setAway] = useState(false);
  const toLatest = () => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; };

  useLayoutEffect(() => {
    if (!shown.current) {                       // an agent opens at its latest messages
      shown.current = new Set(agent.messages.map((m) => m.key));
      toLatest();
      return;
    }
    const added = newMessages(agent.messages, shown.current);
    for (const m of added) shown.current.add(m.key);
    if (stuck.current) toLatest();
    else if (added.length) setUnseen((n) => n + unseenOf(added, showAll));
  }, [agent.messages, agent.thinking, showAll]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const keep = new ResizeObserver(() => { if (stuck.current) toLatest(); });
    keep.observe(el);
    return () => keep.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
    setAway(!stuck.current);
    if (stuck.current) setUnseen(0);
  };
  const jump = () => { stuck.current = true; setAway(false); setUnseen(0); toLatest(); };
  const items = talkItems(agent.messages, agent.lanes?.round).filter((i) => i.kind !== "message" || showAll || !bubbleFor(i.message, "").detail);
  const bubble = (m: AgentMessage) => <MessageBubble key={m.key} message={m} labels={labels} step={m.type === "brief" ? stateOf(m) : undefined} />;
  const stateOf = (m: AgentMessage) => stepState(agent.messages, agent.messages.indexOf(m), !agent.over && !agent.paused);
  const plural = unseen === 1 ? "" : "s";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <ol aria-label="Conversation" aria-live="polite" className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          {items.map((i) => i.kind === "round"
            ? <li key={i.key} role="separator" className="my-1 flex items-center gap-2 text-body text-faint before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">{i.label}</li>
            : i.kind === "steps" ? <StepList key={i.key} agent={agent} item={i} labels={labels} /> : bubble(i.message))}
        </ol>
        {agent.thinking && (
          <p role="status" className="mt-2 flex items-center gap-2 text-body text-muted">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />Planning the next step…
          </p>
        )}
        {!agent.messages.length && !agent.thinking && <p className="text-body text-muted">Nothing said yet.</p>}
      </div>
      {away && unseen > 0 && (
        <button type="button" onClick={jump} aria-label={`Show the ${unseen} new message${plural}`}
          className="absolute bottom-2 left-1/2 flex -translate-x-1/2 cursor-pointer items-center gap-1 rounded-full border border-accent/50 bg-bar px-3 py-0.5 text-body text-bright shadow-lg">
          {`${unseen} new message${plural}`}<Icon name="down" />
        </button>
      )}
    </div>
  );
}
