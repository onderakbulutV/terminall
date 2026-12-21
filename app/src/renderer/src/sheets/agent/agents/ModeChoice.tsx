import { useState } from "react";
import type { AgentMission, AgentMode } from "@shared/agent";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { MODE_CHOICES, modeChanged } from "../agentModes";
import { Select } from "../../../components/Select";
import { inform } from "../../../feedback/feedback";

/** How the agent's steps go, under its message field. The agent it was drawn for is the one it changes. */
export function ModeChoice({ agent }: { agent: AgentMission }) {
  const { reload } = useAgentContext();
  const [busy, setBusy] = useState(false);
  const change = async (mode: AgentMode) => {
    const id = agent.id;
    setBusy(true);
    const r = await call("agentsMode", { id, mode });
    setBusy(false);
    if (!warnIf(r)) inform(modeChanged(mode));
    await reload();
  };
  return (
    <Select aria-label="How its steps go" value={agent.mode} disabled={busy} className="w-48"
      title={MODE_CHOICES.find((c) => c.mode === agent.mode)?.help} onChange={(e) => void change(e.target.value as AgentMode)}>
      {MODE_CHOICES.map((c) => <option key={c.mode} value={c.mode} title={c.help}>{c.label}</option>)}
    </Select>
  );
}
