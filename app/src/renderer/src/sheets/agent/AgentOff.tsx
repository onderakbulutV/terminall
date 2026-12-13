import { openSettings } from "../../settings/openSettings";
import { Button } from "./ui";

/** What the chat is, while it is off, and where to turn it on. */
export function AgentOff() {
  return (
    <div className="flex max-w-xl flex-col gap-2 p-6 text-body">
      <p className="text-text">
        General Agent Chat turns one request into a separate coding prompt for each project, which you review, approve and
        send to a live Claude Code or Codex session.
      </p>
      <p className="text-muted">It is off. Turn it on in Settings › Agent, where you also choose who drafts the prompts.</p>
      <div><Button primary onClick={() => openSettings("agent")}>Open Settings › Agent</Button></div>
    </div>
  );
}
