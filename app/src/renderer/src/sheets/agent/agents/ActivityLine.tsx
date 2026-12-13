import { useState } from "react";
import type { AgentCard, AgentMission } from "@shared/agent";
import { call, warnIf } from "../agentApi";
import { activityFor } from "../agentState";
import { useAgentContext } from "../AgentContext";
import { useAgents } from "../agentsStore";
import { TaskCard } from "../card/TaskCard";

const TOOL = "cursor-pointer rounded-md border border-border px-2 py-0.5 text-[11px] text-muted hover:text-bright disabled:cursor-default disabled:opacity-50";

/** One line about a step under way: who has it and what it does, with its details (the step as sent, what its run
 *  did) behind Details, and Stop while its run goes. It doesn't pulse while the agent is paused or over. */
export function ActivityLine({ agent, card, slotLabel }: { agent: AgentMission; card: AgentCard; slotLabel: string }) {
  const { reload } = useAgentContext();
  const open = useAgents((s) => Boolean(s.details[agent.id]));
  const [stopping, setStopping] = useState(false);
  const line = activityFor(card, slotLabel);
  const still = agent.over || agent.paused;
  const stop = async () => {
    const id = card.id;                          // the run this button was drawn for, whatever comes next
    setStopping(true);
    warnIf(await call("agentRunStop", { cardId: id }), 4);
    setStopping(false);
    await reload();
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div role="status" className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs ${line.tone === "ask" ? "border-warn/50 bg-warn/5" : "border-border bg-bar/50"}`}>
        <span className={`h-2 w-2 shrink-0 rounded-full ${line.tone === "ask" ? "bg-warn" : "bg-accent"} ${still ? "" : "animate-pulse"}`} />
        <span className="min-w-0 flex-1">
          <span className={line.tone === "ask" ? "text-warn" : "text-text"}>{line.text}</span>
          {line.doing && <span className="ml-2 text-muted">{line.doing}</span>}
        </span>
        <button type="button" aria-expanded={open} className={TOOL} onClick={() => useAgents.getState().toggle("details", agent.id)}>
          {open ? "Hide details" : "Details"}
        </button>
        {card.running && !card.stopping && <button type="button" disabled={stopping} className={TOOL} onClick={() => void stop()}>Stop the run</button>}
      </div>
      {open && <TaskCard key={card.id} card={card} compact slotLabel={slotLabel} />}
    </div>
  );
}
