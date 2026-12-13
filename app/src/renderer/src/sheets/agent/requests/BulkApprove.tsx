import { useState } from "react";
import type { AgentCard } from "@shared/agent";
import { call } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { approvalDisabled } from "../chains";
import { useRequests } from "../requestsStore";
import { Button } from "../ui";
import { succeed, warn } from "../../../feedback/feedback";

/** "Approve and send all N ready cards", when more than one card of the chat is ready (each as it is shown). */
export function BulkApprove({ cards }: { cards: AgentCard[] }) {
  const { view, reload } = useAgentContext();
  const saving = useRequests((s) => Object.keys(s.retargeting).length > 0);
  const [clicked, setClicked] = useState(false);
  const ready = cards.filter((c) => c.approvable && c.state === "awaiting approval" && c.target);
  if (ready.length < 2) return null;

  const approve = async () => {
    if (saving) { warn("A session change is still saving", "Approve once it's saved."); return; }
    const shown = ready.map((c): [string, string, string] => [c.id, c.prompt, c.target?.sid ?? ""]);
    setClicked(true);
    const r = await call("agentApproveReady", { shown });
    setClicked(false);
    if ("approved" in r && (r.approved || !r.error)) succeed(r.approved === 1 ? "1 card approved" : `${r.approved} cards approved`, "They're sent one after another.");
    else warn(r.error ?? "Nothing was approved.");
    await reload();
  };
  return (
    <div>
      <Button primary disabled={approvalDisabled({ paused: Boolean(view.paused), clicked, waits: saving })} onClick={() => void approve()}>
        {`Approve and send all ${ready.length} ready cards`}
      </Button>
    </div>
  );
}
