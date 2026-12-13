import { useState } from "react";
import type { AgentCard } from "@shared/agent";
import { notify } from "../../../store/toasts";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { approvalDisabled, chainApprovalHelp, chainStepLines, type ChainStepView } from "../chains";
import { Button, LABEL } from "../ui";
import { InfoTip } from "../../../components/InfoTip";

/** The chain's steps and where each goes, with its two approvals (on its first step's card). */
export function ChainApproval({ card, steps, waits }: { card: AgentCard; steps: ChainStepView[]; waits: boolean }) {
  const { view, reload } = useAgentContext();
  const [clicked, setClicked] = useState(false);
  const disabled = approvalDisabled({ paused: Boolean(view.paused), clicked, waits });

  const approve = async (mode: "steps" | "auto") => {
    const { chain, chainRevision } = card;        // the chain as it was shown
    setClicked(true);
    const r = await call("agentApproveChain", { chain, mode, revision: chainRevision });
    setClicked(false);
    if (!warnIf(r)) notify(mode === "auto" ? "Chain approved — step 1 is on its way" : "Chain approved — approve step 1 to send it", "information", 4);
    await reload();
  };

  return (
    <div className="rounded-md border border-border bg-bar/50 px-3 py-2 text-body">
      <p className={LABEL}>A chain: each step's answer is attached to the next step</p>
      <ol className="mt-1 ml-4 list-decimal">
        {chainStepLines(steps).map((s, i) => (
          <li key={i}>
            <span>{s.project}: </span>
            <span className={s.missing ? "text-warn" : ""}>{s.target}</span>
            <span className="text-muted">{s.from}</span>
          </li>
        ))}
      </ol>
      {card.chainMode ? (
        <p className="mt-1 text-ok">
          {card.chainMode === "auto" ? "Runs automatically: each step goes when the one before answers."
            : "Approved: you approve each step before it goes."}
        </p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button primary disabled={disabled} onClick={() => void approve("steps")}>Approve chain</Button>
            <Button disabled={disabled} onClick={() => void approve("auto")}>Run automatically</Button>
            <InfoTip text={chainApprovalHelp(steps)} label="About approving a chain" />
          </div>
        </>
      )}
    </div>
  );
}
