import { useState } from "react";
import type { AgentMission } from "@shared/agent";
import { notify } from "../../../store/toasts";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { Switch } from "../ui";

/** Auto mode, under the agent's message field. The agent it was drawn for is the one it changes. */
export function AutoSwitch({ agent }: { agent: AgentMission }) {
  const { reload } = useAgentContext();
  const [busy, setBusy] = useState(false);
  const on = agent.mode === "auto";
  const change = async (want: boolean) => {
    const id = agent.id;
    setBusy(true);
    const r = await call("agentsMode", { id, auto: want });
    setBusy(false);
    if (!warnIf(r)) notify(want ? "Auto mode on: the agent goes on without asking you" : "Auto mode off: each step waits for you", "information", 4);
    await reload();
  };
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-muted"
      title={on ? "Turn auto mode off: every step waits for your approval again"
        : "Turn auto mode on: the agent approves its steps and allows what its background runs ask, without asking you"}>
      <Switch label="Auto mode" on={on} disabled={busy} onChange={(want) => void change(want)} />
      <span className={on ? "text-accent" : ""}>{on ? "Auto mode on" : "Auto mode off"}</span>
    </span>
  );
}
