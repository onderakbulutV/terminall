import { useState } from "react";
import type { AgentCard } from "@shared/agent";
import { useSheet } from "../../../store/sheet";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { approveLabel, changedSections, retryLabel } from "../cardText";
import { approvalDisabled } from "../chains";
import { Button } from "../ui";
import type { Edits } from "./CardSections";
import { succeed, warn } from "../../../feedback/feedback";

/** A card's buttons: approve (or approve again), retry, stop its run, its session's timeline, and remove. Approving
 *  sends exactly what the card shows: an edit still in a field is saved first and shown for review instead. */
export function CardActions({ card, edits, clearEdits, waits, compact }: {
  card: AgentCard; edits: Edits; clearEdits(): void; waits: boolean; compact: boolean;
}) {
  const { view, reload } = useAgentContext();
  const [clicked, setClicked] = useState(false);
  const [stopping, setStopping] = useState(false);
  const approvalOff = approvalDisabled({ paused: Boolean(view.paused), clicked, waits });

  const approve = async (retry: boolean) => {
    const dirty = card.editable ? changedSections(card, edits) : {};
    if (Object.keys(dirty).length) {
      warnIf(await call("agentEdit", { cardId: card.id, fields: dirty }));
      clearEdits();
      await reload();
      succeed("Edit saved", "Check the new prompt, then approve it.");
      return;
    }
    if (!card.target) { warn("Choose a session first"); return; }
    if (view.paused) { warn(view.paused.reason); return; }
    if (waits) { warn("A session change is still saving", "Approve once it's saved."); return; }
    const { id, prompt } = card, sid = card.target.sid;          // exactly what was shown
    setClicked(true);
    warnIf(await call("agentApprove", { cardId: id, prompt, sid, retry }));
    setClicked(false);
    await reload();
  };
  const stop = async () => {
    setStopping(true);
    warnIf(await call("agentRunStop", { cardId: card.id }));
    setStopping(false);
    await reload();
  };
  const remove = async () => {
    warnIf(await call("agentRemove", { cardId: card.id }));
    await reload();
  };
  const timeline = () => {
    if (card.target) useSheet.getState().open("timeline", { sid: card.target.sid, all: false, query: "" });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {card.approvable && (
        <Button primary disabled={approvalOff} onClick={() => void approve(false)}>{approveLabel(card)}</Button>
      )}
      {card.retry && <Button disabled={approvalOff} onClick={() => void approve(true)}>{retryLabel(card)}</Button>}
      {card.stopping ? <Button disabled onClick={() => {}}>Stopping…</Button>
        : card.running && <Button disabled={stopping || waits} onClick={() => void stop()}>Stop the run</Button>}
      {card.target && !card.background && <Button quiet disabled={waits} onClick={timeline}>Timeline</Button>}
      {!compact && (card.editable || card.removable) && <Button quiet disabled={waits} onClick={() => void remove()}>Remove</Button>}
    </div>
  );
}
