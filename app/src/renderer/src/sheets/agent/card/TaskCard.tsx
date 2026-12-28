import { AGENT_IDS } from "@shared/agents";
import { useState } from "react";
import type { AgentCard } from "@shared/agent";
import type { ModelProvider } from "@shared/agentModels";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { changedSections, slotName, stepNeedsYou, type SectionKey } from "../cardText";
import { useCardUi } from "../cardUi";
import { PILL } from "../ui";
import { Button } from "../../../components/Button";
import { ChevronIcon } from "../../../components/icons";
import { SignInLink } from "../../../settings/SignInLink";
import { CardActions } from "./CardActions";
import { CardSections, type Edits } from "./CardSections";
import { RouteSection } from "./RouteSection";
import { RunApprovals } from "./RunApprovals";
import { RunProgress } from "./RunProgress";

/** The agent a card's run or session is, for signing it in. */
const agentOf = (card: AgentCard): ModelProvider | null => {
  const p = card.target?.provider ?? "";
  return AGENT_IDS.find((a) => p.toLowerCase().startsWith(a)) ?? null;
};

const STATE_TONE: Record<string, string> = {
  "awaiting approval": "text-warn", "needs input": "text-warn", "delivery uncertain": "text-warn", "waiting for your answer": "text-warn",
  blocked: "text-err", failed: "text-err", delivered: "text-ok", sending: "text-accent", staged: "text-accent", submitted: "text-accent",
  "running in the background": "text-accent",
};

/** An agent's step, short: where it goes, its state, its goal in two lines, its session and its approval. Everything
 *  it says, the exact text that is typed and its history are behind Details. `compact`: named by who works on it. */
export function TaskCard({ card, compact = false, slotLabel = "" }: { card: AgentCard; compact?: boolean; slotLabel?: string }) {
  const { reload } = useAgentContext();
  const [edits, setEdits] = useState<Edits>({});
  const opened = useCardUi((s) => Boolean(s.opened[card.id]));
  // a card's approvals wait while a session change of it is being saved
  const waits = useCardUi((s) => Boolean(s.retargeting[card.id]));

  const save = async (key: SectionKey) => {
    const fields = changedSections(card, { [key]: edits[key] });
    if (!card.editable || !Object.keys(fields).length) return;
    warnIf(await call("agentEdit", { cardId: card.id, fields }));
    setEdits((e) => { const next = { ...e }; delete next[key]; return next; });
    await reload();
  };
  const sections = <CardSections card={card} edits={edits} onEdit={(k, v) => setEdits((e) => ({ ...e, [k]: v }))} onSave={(k) => void save(k)} />;
  const state = <span className={`text-body ${STATE_TONE[card.state] ?? "text-muted"}`}>{card.state}</span>;
  const needs = stepNeedsYou(card);

  const details = (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      {card.note && !needs && <p className="text-body text-muted">{card.note}<SignInLink agent={agentOf(card)} text={card.note} signIn={card.signIn} /></p>}
      {sections}
      {card.log.length > 0 && (
        <div>
          <p className="text-body font-medium text-muted">History</p>
          {card.log.map((x, i) => <p key={i} className="text-body text-muted">{`${x.time} · ${x.state}${x.note ? " — " + x.note : ""}`}</p>)}
        </div>
      )}
    </div>
  );

  return (
    <article className="flex flex-col gap-2.5 rounded-xl border border-border bg-panel px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-body">
        {compact ? <b className="text-title text-bright">{slotLabel || card.project || "Step"}</b> : (
          <>
            {card.slot && <span className={PILL}>{slotName(card.slot)}</span>}
            <b className="text-title text-bright" title={card.root}>{card.project || "No project yet"}</b>
            {card.target && <span className="text-muted">{card.target.provider}</span>}
          </>
        )}
        <span className="flex-1" />
        {state}
      </div>
      {card.note && needs && <p className="text-body text-warn">{card.note}<SignInLink agent={agentOf(card)} text={card.note} signIn={card.signIn} /></p>}
      <p className={`text-title text-text ${opened ? "" : "line-clamp-2"}`} title={opened ? undefined : card.goal}>{card.goal}</p>
      {(card.editable || card.projects.length || card.target) ? <RouteSection card={card} />
        : compact && <span className="text-body text-muted">No session yet</span>}
      {card.approvals.length > 0 && <RunApprovals card={card} />}
      <RunProgress card={card} />
      <div className="flex flex-wrap items-center gap-2">
        <CardActions card={card} edits={edits} clearEdits={() => setEdits({})} waits={waits} compact={compact} />
        <span className="flex-1" />
        <Button variant="ghost" aria-expanded={opened} onClick={() => useCardUi.getState().setOpened(card.id, !opened)}
          title={card.editable ? "Read and edit everything the step says, and the exact text that is typed" : "The step as it was sent"}>
          {opened ? "Hide details" : "Details"}<ChevronIcon open={opened} className="size-3.5" />
        </Button>
      </div>
      {opened && details}
    </article>
  );
}
