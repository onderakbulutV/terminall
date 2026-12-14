import { useState } from "react";
import type { AgentMessage } from "@shared/agent";
import { Button } from "../../../components/Button";
import { bubbleFor, initial, type StepState } from "../agentTalk";
import { StepMark } from "./StepMark";

const AVATAR: Record<string, string> = { agent: "bg-accent/25 text-accent", worker: "bg-blue/25 text-blue", you: "bg-ok/25 text-ok", system: "bg-border text-muted" };
const TEXT: Record<string, string> = { good: "text-text", warn: "text-warn", auto: "text-accent", "": "text-text" };

/** One message, short: who and when, then at most two lines of what it says. The rest (its points, the whole text and
 *  the message as it was sent) is behind Details. Your own messages are bubbles on the right, in full. A step the agent
 *  sent (`step`) shows where it stands in place of the avatar. */
export function MessageBubble({ message: m, labels, step }: { message: AgentMessage; labels: Record<string, string>; step?: StepState }) {
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState(false);
  const b = bubbleFor(m, "Agent", labels);

  if (b.side === "you") {
    return (
      <li className="max-w-[80%] self-end rounded-2xl bg-accent/12 px-4 py-2 text-title whitespace-pre-wrap text-bright">{b.title}</li>
    );
  }
  if (b.side === "system") {
    return <li className={`self-center px-2 text-center text-body ${b.tone === "warn" ? "text-warn" : "text-muted"}`}>{b.title}</li>;
  }
  const more = b.lines.length > 0 || b.title.length > 140 || Boolean(m.raw);
  return (
    <li className="flex gap-3 py-1">
      {step
        ? <span className="mt-1 grid size-6 shrink-0 place-items-center"><StepMark state={step} /></span>
        : <span aria-hidden="true" className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-body font-bold ${AVATAR[b.side]}`}>{initial(b.who)}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-body">
          <span className="font-medium text-bright">{b.who}</span>
          <span className="text-faint">{m.time}</span>
          {more && (
            <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-auto">
              {open ? "Hide details" : "Details"}
            </Button>
          )}
        </div>
        <p className={`text-title ${TEXT[b.tone]} ${open ? "whitespace-pre-wrap" : "line-clamp-2"}`}>{b.title}</p>
        {open && (
          <div className="mt-1.5 flex flex-col gap-1.5">
            {b.lines.length > 0 && <ul className="ml-5 list-disc text-body text-text">{b.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>}
            {m.raw && (
              <>
                <button type="button" aria-expanded={raw} onClick={() => setRaw(!raw)}
                  title="This message as it was sent, in the agents' format (terminall-agents/1)"
                  className="cursor-pointer self-start text-body text-faint hover:text-bright">{raw ? "Hide as sent" : "As sent"}</button>
                {raw && <pre className="max-h-64 overflow-auto rounded-lg bg-bar p-2.5 font-mono text-body whitespace-pre-wrap text-muted">{m.raw}</pre>}
              </>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
