import { useState } from "react";
import type { AgentCard } from "@shared/agent";
import type { ModelProvider } from "@shared/agentModels";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { changedSections, slotName, stepNeedsYou, type SectionKey } from "../cardText";
import { holdsChainApproval, type ChainStepView } from "../chains";
import { useRequests } from "../requestsStore";
import { PILL } from "../ui";
import { Button } from "../../../components/Button";
import { ChevronIcon } from "../../../components/icons";
import { SignInLink } from "../../../settings/SignInLink";
import { CardActions } from "./CardActions";
import { CardSections, type Edits } from "./CardSections";
import { ChainApproval } from "./ChainApproval";
import { RouteSection } from "./RouteSection";
import { RunApprovals } from "./RunApprovals";
import { RunProgress } from "./RunProgress";

/** The agent a card's run or session is, for signing it in. */
const agentOf = (card: AgentCard): ModelProvider | null => {
  const p = card.target?.provider ?? "";
  return /^codex/i.test(p) ? "codex" : /^claude/i.test(p) ? "claude" : /^grok/i.test(p) ? "grok" : null;
};

const STATE_TONE: Record<string, string> = {
  "awaiting approval": "text-warn", "needs input": "text-warn", "delivery uncertain": "text-warn", "waiting for your answer": "text-warn",
  blocked: "text-err", failed: "text-err", delivered: "text-ok", sending: "text-accent", staged: "text-accent", submitted: "text-accent",
  "running in the background": "text-accent",
};

/** A task card, short: where it goes, its state, its goal in two lines, its session and its approval. Everything it
 *  says, the exact text that is typed and its history are behind Details. `compact`: an agent's step (named by who
 *  works on it). `steps`: its chain's steps, if any. */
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
      {card.source && <p className="text-body text-faint">{`From your request: “${card.source}”`}</p>}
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
            {card.chain && <span className={PILL}>{`Step ${card.step} of ${card.steps}`}</span>}
            <b className="text-title text-bright" title={card.root}>{card.project || "No project yet"}</b>
            {card.target && <span className="text-muted">{card.target.provider}</span>}
          </>
        )}
        <span className="flex-1" />
        {state}
      </div>
      {card.note && needs && <p className="text-body text-warn">{card.note}<SignInLink agent={agentOf(card)} text={card.note} signIn={card.signIn} /></p>}
      {holdsChainApproval(card, steps) && <ChainApproval card={card} steps={steps} waits={waits} />}
      <p className={`text-title text-text ${opened ? "" : "line-clamp-2"}`} title={opened ? undefined : card.goal}>{card.goal}</p>
      {(card.editable || card.projects.length || card.target) ? <RouteSection card={card} />
        : compact && <span className="text-body text-muted">No session yet</span>}
      {card.approvals.length > 0 && <RunApprovals card={card} />}
      <RunProgress card={card} />
      <div className="flex flex-wrap items-center gap-2">
        <CardActions card={card} edits={edits} clearEdits={() => setEdits({})} waits={waits} compact={compact} />
        <span className="flex-1" />
        <Button variant="ghost" aria-expanded={opened} onClick={() => useRequests.getState().setOpened(card.id, !opened)}
          title={card.editable ? "Read and edit everything the step says, and the exact text that is typed" : "The step as it was sent"}>
          {opened ? "Hide details" : "Details"}<ChevronIcon open={opened} className="size-3.5" />
        </Button>
      </div>
      {opened && details}
    </article>
  );
}
