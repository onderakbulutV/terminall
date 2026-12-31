import { useState } from "react";
import type { AgentGithub, AgentMission } from "@shared/agent";
import { call, warnIf } from "../agentApi";
import { useAgentContext } from "../AgentContext";
import { GITHUB_SWITCHES, githubAfter, githubOn } from "../agentModes";
import { InfoTip } from "../../../components/InfoTip";
import { Switch } from "../ui";

/** What the agent may do on GitHub without asking, for one that works on its own. */
export function GithubChoice({ agent }: { agent: AgentMission }) {
  const { reload } = useAgentContext();
  const [busy, setBusy] = useState(false);
  const change = async (github: AgentGithub) => {
    setBusy(true);
    warnIf(await call("agentsGithub", { id: agent.id, github }));
    setBusy(false);
    await reload();
  };
  return (
    <div>
      <p className="mb-1 text-body font-medium text-faint">Without asking</p>
      {GITHUB_SWITCHES.map((g) => (
        <div key={g.id} className="flex min-h-8 items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-text">{g.label}<InfoTip text={g.help} label={`About ${g.label}`} /></span>
          <Switch label={g.label} disabled={busy} on={githubOn(agent.github, g.id)} onChange={(on) => void change(githubAfter(g.id, on))} />
        </div>
      ))}
    </div>
  );
}
