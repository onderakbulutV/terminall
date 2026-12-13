import { useState } from "react";
import type { AgentCard } from "@shared/agent";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { changedSections, slotName, stepNeedsYou, type SectionKey } from "../cardText";
import { holdsChainApproval, type ChainStepView } from "../chains";
import { useRequests } from "../requestsStore";
import { PILL } from "../ui";
import { CardActions } from "./CardActions";
import { CardSections, type Edits } from "./CardSections";
import { ChainApproval } from "./ChainApproval";
import { RouteSection } from "./RouteSection";
import { RunApprovals } from "./RunApprovals";
import { RunProgress } from "./RunProgress";

const STATE_TONE: Record<string, string> = {
  "awaiting approval": "text-warn", "needs input": "text-warn", "delivery uncertain": "text-warn", "waiting for your answer": "text-warn",
  blocked: "text-err", failed: "text-err", delivered: "text-ok", sending: "text-accent", staged: "text-accent", submitted: "text-accent",
  "running in the background": "text-accent",
};

/** A task card: where it goes, what it says, the exact text, and its approvals. `compact`: an agent's step, whose
 *  fields and exact text are one click away ("Review and edit the step"). `steps`: its chain's steps, if any. */
export function TaskCard({ card, steps = [], compact = false, slotLabel = "" }: {
  card: AgentCard; steps?: ChainStepView[]; compact?: boolean; slotLabel?: string;
}) {
  const { reload } = useAgentContext();
  const [edits, setEdits] = useState<Edits>({});
  const retargeting = useRequests((s) => s.retargeting);
  const opened = useRequests((s) => Boolean(s.opened[card.id]));
  // a card's approvals wait while a session change of it (or of a step of its chain) is being saved
  const waits = Boolean(retargeting[card.id]) || steps.some((s) => retargeting[s.id]);

  const save = async (key: SectionKey) => {
    const fields = changedSections(card, { [key]: edits[key] });
    if (!card.editable || !Object.keys(fields).length) return;
    warnIf(await call("agentEdit", { cardId: card.id, fields }), 4);
    setEdits((e) => { const next = { ...e }; delete next[key]; return next; });
    await reload();
  };
  const sections = <CardSections card={card} edits={edits} onEdit={(k, v) => setEdits((e) => ({ ...e, [k]: v }))} onSave={(k) => void save(k)} />;
  const state = <span className={`text-[11px] ${STATE_TONE[card.state] ?? "text-muted"}`}>{card.state}</span>;
  const needs = stepNeedsYou(card);

  return (
    <article className={`flex flex-col gap-2 rounded-lg border border-border bg-panel px-3 py-2.5 ${compact ? "" : "shadow-sm"}`}>
      {compact ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <b className="text-bright">{slotLabel || card.project || "Step"}</b>
          {card.editable || card.projects.length || card.target ? <RouteSection card={card} />
            : <span className="text-muted">no session yet</span>}
          {state}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {card.slot && <span className={PILL}>{slotName(card.slot)}</span>}
          {card.chain && <span className={PILL}>{`Step ${card.step} of ${card.steps}`}</span>}
          <b className="text-bright">{card.project || "no project"}</b>
          <span className="text-faint">{card.root}</span>
          {state}
          {card.target && <span className={`text-[11px] font-semibold ${card.target.provider === "Codex" ? "text-ok" : "text-accent"}`}>{card.target.provider}</span>}
        </div>
      )}
      {card.note && (!compact || needs) && <p className="text-xs text-warn">{card.note}</p>}
      {holdsChainApproval(card, steps) && <ChainApproval card={card} steps={steps} waits={waits} />}
      {compact ? (
        <>
          <p className="text-xs text-text">{card.goal}</p>
          <details open={opened} onToggle={(e) => useRequests.getState().setOpened(card.id, e.currentTarget.open)}>
            <summary className="cursor-pointer text-[11px] text-muted hover:text-bright">
              {card.editable ? "Review and edit the step" : "The step as it was sent"}
            </summary>
            <div className="mt-2 flex max-h-96 flex-col gap-2 overflow-auto">
              {card.note && !needs && <p className="text-xs text-muted">{card.note}</p>}
              {sections}
            </div>
          </details>
        </>
      ) : (
        <>
          <RouteSection card={card} />
          {sections}
          {card.source && <p className="text-[11px] text-faint">{`From your request: “${card.source}”`}</p>}
        </>
      )}
      {card.approvals.length > 0 && <RunApprovals card={card} />}
      <RunProgress card={card} />
      <CardActions card={card} edits={edits} clearEdits={() => setEdits({})} waits={waits} compact={compact} />
      {card.log.length > 0 && !compact && (
        <details>
          <summary className="cursor-pointer text-[11px] text-muted hover:text-bright">History</summary>
          {card.log.map((x, i) => <p key={i} className="text-[11px] text-muted">{`${x.time} · ${x.state}${x.note ? " — " + x.note : ""}`}</p>)}
        </details>
      )}
    </article>
  );
}
