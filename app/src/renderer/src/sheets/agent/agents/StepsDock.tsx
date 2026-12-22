import { useEffect, useRef, useState } from "react";
import type { AgentMission } from "@shared/agent";
import { Button } from "../../../components/Button";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { laneRequests, lanesLine, type LaneRequest } from "../agentState";
import { PRE } from "../ui";
import { stepListId } from "./StepList";

const SETTLE = 400;      // a request that just appeared can't take a click meant for the one before it

/** Of an agent's steps that run at the same time, only what matters now: the request that waits for you, or one line
 *  while they work. The steps themselves are in the conversation. */
export function StepsDock({ agent }: { agent: AgentMission }) {
  const { view } = useAgentContext();
  const order = useRef<string[]>([]);
  const requests = laneRequests(agent, view.cards, order.current);
  order.current = requests.map((r) => r.key);
  const line = lanesLine(agent);
  if (requests.length) return <Request key={requests[0].key} request={requests[0]} of={requests.length} />;
  if (!line || !agent.lanes) return null;
  const { round } = agent.lanes;
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-border bg-panel py-1 pr-1.5 pl-4 text-body text-text">
      <span className={`size-2 shrink-0 rounded-full bg-accent ${agent.paused ? "" : "animate-pulse motion-reduce:animate-none"}`} />
      <span className="min-w-0 flex-1 truncate">{line}</span>
      <Button variant="ghost" size="sm" onClick={() => document.getElementById(stepListId(agent.id, round))?.scrollIntoView({ block: "start" })}>Show steps</Button>
    </div>
  );
}

function Request({ request: r, of }: { request: LaneRequest; of: number }) {
  const { reload } = useAgentContext();
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setBusy(false), SETTLE);
    return () => clearTimeout(t);
  }, []);
  const answer = async (allow: boolean) => {
    setBusy(true);
    warnIf(await call("agentRunAnswer", { cardId: r.card, approvalId: r.approval.id, allow }));
    await reload();
    setBusy(false);
  };
  return (
    <section aria-label="Waiting for your answer" className="flex flex-col gap-2.5 rounded-xl border border-border bg-panel p-4 text-body">
      <div className="flex items-baseline gap-3">
        <p role="alert" className="min-w-0 flex-1 text-title font-medium text-bright">{`${r.label} asks to ${r.approval.title}`}</p>
        {of > 1 && <span className="text-muted">{`1 of ${of}`}</span>}
      </div>
      {r.approval.detail && <pre className={PRE}>{r.approval.detail}</pre>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {r.why && <p className="min-w-0 flex-1 basis-52 text-muted">{`Auto mode left this for you: ${r.why}.`}</p>}
        <Button disabled={busy} onClick={() => void answer(false)}>Deny</Button>
        <Button variant="primary" disabled={busy} onClick={() => void answer(true)}>Allow</Button>
      </div>
    </section>
  );
}
