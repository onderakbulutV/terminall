import type { Replies } from "@shared/queries";

/** A session's messages as text (never as HTML), oldest first. */
export function Turns({ replies, turns = replies.turns }: { replies: Replies; turns?: Replies["turns"] }) {
  return (
    <ol className="flex flex-col gap-3">
      {turns.map((turn, i) => (
        <li key={i} className={`rounded-lg border px-3 py-2 text-sm whitespace-pre-wrap ${
          turn.role === "you" ? "border-accent/40 bg-accent/10 text-bright" : "border-border bg-panel text-text"}`}>
          <p className="mb-1 text-[11px] text-faint">{turn.role === "you" ? "You" : `◆ ${replies.agent}`} · {turn.time}</p>
          {turn.text}
        </li>
      ))}
    </ol>
  );
}
