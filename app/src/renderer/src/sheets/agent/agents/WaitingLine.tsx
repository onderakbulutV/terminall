import { useState } from "react";
import type { AgentMission } from "@shared/agent";
import { Button } from "../ui";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";

/** While every plan the agent could use is used up: which ones, when it goes on by itself, and a way not to wait. */
export function WaitingLine({ agent }: { agent: AgentMission }) {
  const { reload } = useAgentContext();
  const [busy, setBusy] = useState(false);
  const goOn = async () => {
    setBusy(true);
    warnIf(await call("agentsReply", { id: agent.id, text: "" }));
    setBusy(false);
    await reload();
  };
  return (
    <div role="status" className="flex items-center gap-3 rounded-md border border-border bg-bar/50 px-3 py-1.5 text-body">
      <span className="h-2 w-2 shrink-0 rounded-full bg-faint" />
      <span className="min-w-0 flex-1 text-text">{agent.note}</span>
      <Button quiet disabled={busy} title="Try now, if you have more usage than the plan's window says" onClick={() => void goOn()}>Go on now</Button>
    </div>
  );
}
