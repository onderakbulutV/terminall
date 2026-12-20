import { openSettings } from "../../settings/openSettings";
import { Button } from "./ui";

/** What Agents are, while they are off, and where to turn them on. */
export function AgentOff() {
  return (
    <div className="flex max-w-xl flex-col gap-2 p-6 text-body">
      <p className="text-text">
        An agent works on a goal one step at a time: its supervisor plans each step, a Claude Code or Codex session does
        it, and the supervisor reads the answer before the next one.
      </p>
      <p className="text-muted">Agents are off. Turn them on in Settings › Supervisor.</p>
      <div><Button primary onClick={() => openSettings("agent")}>Open Settings › Supervisor</Button></div>
    </div>
  );
}
