import { useState } from "react";
import type { AgentMission } from "@shared/agent";
import { IconOnlyButton } from "../../../components/Button";
import { ChevronIcon, StopIcon } from "../../../components/icons";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { bubbleFor, type TalkItem } from "../agentTalk";
import { useAgents } from "../agentsStore";
import { RunProgress } from "../card/RunProgress";
import { StepMark } from "./StepMark";
import { stepRows, type StepRow } from "./stepRows";

export const stepListId = (agent: string, round: number): string => `steps-${agent}-${round}`;

/** A round's steps that run at the same time, as one list in the conversation: a row each, how their work ended under
 *  them. It stays in its place once they are done. */
export function StepList({ agent, item, labels }: { agent: AgentMission; item: Extract<TalkItem, { kind: "steps" }>; labels: Record<string, string> }) {
  const { view } = useAgentContext();
  const rows = stepRows(item, agent, view.cards, labels);
  const end = item.end && bubbleFor(item.end, "");
  return (
    <li id={stepListId(agent.id, item.round)} className="@container my-1 flex scroll-mt-3 flex-col gap-1.5">
      <p className="px-4 text-body text-muted">{`${rows.length} step${rows.length === 1 ? "" : "s"} at the same time`}</p>
      <ul className="overflow-hidden rounded-xl border border-border bg-panel">
        {rows.map((row) => <Step key={row.id} row={row} open={`${agent.id}:${item.round}:${row.id}`} />)}
      </ul>
      {end && <p className={`px-4 text-body ${end.tone === "warn" ? "text-warn" : "text-muted"}`}>{end.title}</p>}
    </li>
  );
}

function Step({ row, open: key }: { row: StepRow; open: string }) {
  const { reload } = useAgentContext();
  const open = useAgents((s) => Boolean(s.details[key]));
  const [stopping, setStopping] = useState(false);
  const { card } = row;
  const stop = async () => {
    if (!card) return;
    setStopping(true);
    warnIf(await call("agentRunStop", { cardId: card.id }));
    setStopping(false);
    await reload();
  };
  return (
    <li aria-label={row.label} className="group/step">
      <div className="relative flex items-center gap-1 py-2 pr-3 pl-4 hover:bg-row-hover">
        <button type="button" aria-expanded={open} onClick={() => useAgents.getState().toggle("details", key)}
          className="grid min-h-7 min-w-0 flex-1 cursor-pointer grid-cols-[1rem_1fr_auto] items-center gap-x-3 text-left text-body after:absolute after:inset-0 @xl:grid-cols-[1rem_7rem_1fr_auto]">
          <StepMark state={row.mark} waiting={row.asks} />
          <span className="truncate font-medium text-bright" title={row.label}>{row.label}</span>
          <span title={row.goal} className={`order-last col-span-2 col-start-2 text-muted @xl:order-none @xl:col-span-1 @xl:col-start-auto ${open ? "" : "line-clamp-2 @xl:line-clamp-1"}`}>{row.goal}</span>
          <span className={row.asks ? "text-warn" : "text-muted"}>{row.text}</span>
        </button>
        <span className="grid size-7 shrink-0 place-items-center">
          {card?.running && !card.stopping && (
            <IconOnlyButton size="sm" label={`Stop ${row.label}`} disabled={stopping} onClick={() => void stop()} className="relative z-10"><StopIcon className="size-3" /></IconOnlyButton>
          )}
        </span>
        <span className="text-faint"><ChevronIcon open={open} className="size-3.5" /></span>
      </div>
      {row.note && <p className="pr-4 pb-2.5 pl-11 text-body text-warn">{row.note}</p>}
      {open && (
        <div className="flex flex-col gap-2.5 pt-1 pr-4 pb-3 pl-11 text-body">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            {row.facts.map(([name, text]) => (
              <div key={name} className="contents"><dt className="text-muted">{name}</dt><dd className="min-w-0 break-words text-text">{text}</dd></div>
            ))}
          </dl>
          {row.lines.length > 0 && <ul className="ml-4 list-disc text-text">{row.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
          {card && <RunProgress card={card} />}
        </div>
      )}
      <div className="ml-11 border-b border-border group-last/step:hidden" />
    </li>
  );
}
