import { useState } from "react";
import type { AgentCard, AgentRunApproval } from "@shared/agent";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { Button, LABEL, PRE } from "../ui";

/** What a background run asks to do, each with the full command or change, to allow or deny. */
export function RunApprovals({ card }: { card: AgentCard }) {
  return (
    <div className="flex flex-col gap-2">
      {card.approvals.map((a) => <RunApproval key={a.id} card={card} approval={a} />)}
    </div>
  );
}

function RunApproval({ card, approval }: { card: AgentCard; approval: AgentRunApproval }) {
  const { reload } = useAgentContext();
  const [busy, setBusy] = useState(false);
  const decide = async (allow: boolean) => {
    setBusy(true);
    warnIf(await call("agentRunAnswer", { cardId: card.id, approvalId: approval.id, allow }), 4);
    setBusy(false);
    await reload();
  };
  return (
    <div className="rounded-md border border-warn/40 bg-warn/5 px-3 py-2">
      <p className={LABEL}>{`${card.target?.provider ?? "The run"} asks to ${approval.title}`}</p>
      {approval.detail && <pre className={`${PRE} mt-1`}>{approval.detail}</pre>}
      <div className="mt-2 flex gap-2">
        <Button primary disabled={busy} onClick={() => void decide(true)}>Allow</Button>
        <Button disabled={busy} onClick={() => void decide(false)}>Deny</Button>
      </div>
    </div>
  );
}
