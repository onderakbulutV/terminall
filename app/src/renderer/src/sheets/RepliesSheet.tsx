import type { SheetProps } from "./registry";
import { useQuery } from "./useQuery";

/** A session's last messages, as text, refreshed every two seconds. */
export function RepliesSheet({ args }: SheetProps) {
  const sid = String(args.sid ?? "");
  const loaded = useQuery("replies", { sid }, 2000);
  if (loaded.state === "loading") return <p className="p-4 text-xs text-muted">Loading…</p>;
  if (loaded.state === "error") return <p className="p-4 text-xs text-err">{loaded.error}</p>;
  const replies = loaded.value;
  if (!replies) return <p className="p-4 text-xs text-muted">That session isn't listed any more.</p>;
  return (
    <div className="mx-auto max-w-4xl p-4">
      <p className="mb-3 text-xs text-muted">{replies.title} · {replies.sub}{replies.working ? " · working…" : ""}</p>
      <ol className="flex flex-col gap-3">
        {replies.turns.map((turn, i) => (
          <li key={i} className={`rounded-lg border px-3 py-2 text-sm whitespace-pre-wrap ${
            turn.role === "you" ? "border-accent/40 bg-accent/10 text-bright" : "border-border bg-panel text-text"}`}>
            <p className="mb-1 text-[11px] text-faint">{turn.role === "you" ? "You" : replies.agent} · {turn.time}</p>
            {turn.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
