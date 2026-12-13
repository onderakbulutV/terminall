import { useState } from "react";
import type { AgentMessage } from "@shared/agent";
import { bubbleFor, initial } from "../agentTalk";

const SIDE: Record<string, string> = {
  agent: "self-start border-border bg-panel", worker: "self-start border-blue/30 bg-blue/5",
  you: "self-end border-accent/40 bg-accent/10", system: "self-center border-transparent bg-transparent text-muted",
};
const TONE: Record<string, string> = { good: "border-ok/40", warn: "border-warn/50 bg-warn/5", auto: "border-accent/30", "": "" };
const AVATAR: Record<string, string> = { agent: "bg-accent/25 text-accent", worker: "bg-blue/25 text-blue", you: "bg-ok/25 text-ok", system: "bg-border text-muted" };

/** One message of the conversation, with who sent it and when, and the message as it was sent behind "As sent". Its
 *  name is in the header above, so the agent's own bubbles say "Agent". */
export function MessageBubble({ message: m, labels }: { message: AgentMessage; labels: Record<string, string> }) {
  const [raw, setRaw] = useState(false);
  const b = bubbleFor(m, "Agent", labels);
  return (
    <li className={`flex max-w-[85%] flex-col gap-1 rounded-lg border px-3 py-2 text-body ${SIDE[b.side]} ${TONE[b.tone]}`}>
      <div className="flex items-center gap-1.5 text-body">
        <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full text-body font-bold ${AVATAR[b.side]}`}>{initial(b.who)}</span>
        <span className="font-medium text-bright">{b.who}</span>
        <span className="text-faint">{m.time}</span>
        <button type="button" aria-expanded={raw} onClick={() => setRaw(!raw)}
          title="This message as it was sent, in the agents' format (terminall-agents/1)"
          className="ml-auto cursor-pointer text-body text-faint hover:text-bright">As sent</button>
      </div>
      <p className={`whitespace-pre-wrap ${b.tone === "warn" ? "text-warn" : b.side === "system" ? "text-muted" : "text-text"}`}>{b.title}</p>
      {b.lines.length > 0 && <ul className="ml-4 list-disc text-text">{b.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>}
      {raw && <pre className="max-h-64 overflow-auto rounded bg-bar p-2 font-mono text-body whitespace-pre-wrap text-muted">{m.raw}</pre>}
    </li>
  );
}
