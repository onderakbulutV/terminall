import { openSettings } from "../settings/openSettings";

/** What the General Agent Chat and Agents panels say while it is turned off. */
export function AgentOffNote() {
  return (
    <div className="px-2 text-body text-muted">
      <p>General Agent Chat and Agents are off.</p>
      <button type="button" onClick={() => openSettings("agent")} className="mt-1 cursor-pointer text-accent hover:underline">
        Turn them on in Settings
      </button>
    </div>
  );
}
