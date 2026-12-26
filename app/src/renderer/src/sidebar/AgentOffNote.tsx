import { openSettings } from "../settings/openSettings";

/** What the Agents panel says while agents are turned off. */
export function AgentOffNote() {
  return (
    <div className="px-2 text-body text-muted">
      <p>Agents are off.</p>
      <button type="button" onClick={() => openSettings("agents")} className="mt-1 cursor-pointer text-accent hover:underline">
        Turn them on in Settings
      </button>
    </div>
  );
}
