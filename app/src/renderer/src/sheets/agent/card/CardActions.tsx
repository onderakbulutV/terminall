import { useState } from "react";
import type { AgentCard } from "@shared/agent";
import { useSheet } from "../../../store/sheet";
import { notify } from "../../../store/toasts";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { approveLabel, changedSections, retryLabel } from "../cardText";
import { approvalDisabled } from "../chains";
import { Button } from "../ui";
import type { Edits } from "./CardSections";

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
      warnIf(await call("agentEdit", { cardId: card.id, fields: dirty }), 4);
      clearEdits();
      await reload();
      notify("Your edit is saved — check the new prompt, then approve it", "information", 4);
      return;
    }
    if (!card.target) { notify("Choose a session first", "warning", 3); return; }
    if (view.paused) { notify(view.paused.reason, "warning", 5); return; }
    if (waits) { notify("A session change is still being saved — approve after it", "warning", 3); return; }
    const { id, prompt } = card, sid = card.target.sid;          // exactly what was shown
    setClicked(true);
    warnIf(await call("agentApprove", { cardId: id, prompt, sid, retry }));
    setClicked(false);
    await reload();
  };
  const stop = async () => {
    setStopping(true);
    warnIf(await call("agentRunStop", { cardId: card.id }), 4);
    setStopping(false);
    await reload();
  };
  const remove = async () => {
    warnIf(await call("agentRemove", { cardId: card.id }), 4);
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
