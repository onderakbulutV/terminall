import { useState } from "react";
import type { AgentCard } from "@shared/agent";
import { notify } from "../../../store/toasts";
import { call } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { approvalDisabled } from "../chains";
import { useRequests } from "../requestsStore";
import { Button } from "../ui";

/** "Approve and send all N ready cards", when more than one card of the chat is ready (each as it is shown). */
export function BulkApprove({ cards }: { cards: AgentCard[] }) {
  const { view, reload } = useAgentContext();
  const saving = useRequests((s) => Object.keys(s.retargeting).length > 0);
  const [clicked, setClicked] = useState(false);
  const ready = cards.filter((c) => c.approvable && c.state === "awaiting approval" && c.target);
  if (ready.length < 2) return null;

  const approve = async () => {
    if (saving) { notify("A session change is still being saved — approve after it", "warning", 3); return; }
    const shown = ready.map((c): [string, string, string] => [c.id, c.prompt, c.target?.sid ?? ""]);
    setClicked(true);
    const r = await call("agentApproveReady", { shown });
    setClicked(false);
    if ("approved" in r && (r.approved || !r.error)) notify(`${r.approved} card(s) approved — sending one after another`, "information", 3);
    else notify(r.error ?? "Nothing was approved.", "warning", 5);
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
