import { useEffect, useRef } from "react";
import type { SheetProps } from "./registry";
import { ReplyComposer } from "./replies/ReplyComposer";
import { Turns } from "./replies/Turns";
import { useQuery } from "./useQuery";

/** A session's last messages, as text, refreshed every two seconds, and the reply field under them. */
export function RepliesSheet({ args }: SheetProps) {
  const sid = String(args.sid ?? "");
  const loaded = useQuery("replies", { sid }, 2000);
  const scroll = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const replies = loaded.state === "ready" ? loaded.value : null;
  const signature = replies ? JSON.stringify([replies.turns, replies.working]) : "";
  useEffect(() => {                                    // the newest message stays in view unless scrolled up
    const box = scroll.current;
    if (box && atEnd.current) box.scrollTop = box.scrollHeight;
  }, [signature]);

  return (
    <div className="flex h-full flex-col">
      <div ref={scroll} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto outline-none"
        onScroll={(e) => {
          const box = e.currentTarget;
          atEnd.current = box.scrollTop >= box.scrollHeight - box.clientHeight - 24;
        }}>
        {loaded.state === "loading" && <p className="p-4 text-xs text-muted">Loading…</p>}
        {loaded.state === "error" && <p className="p-4 text-xs text-err">{loaded.error}</p>}
        {loaded.state === "ready" && !replies && <p className="p-4 text-xs text-muted">That session isn't listed any more.</p>}
        {replies && (
          <div className="mx-auto max-w-4xl p-4">
            <p className="mb-3 text-xs text-muted">{replies.title} · {replies.sub} · ⌘Enter: send the reply · Esc: close</p>
            <Turns replies={replies} />
            {replies.working && <p className="mt-3 text-xs text-muted">… {replies.agent} is working — the reply will appear here as it arrives</p>}
            {!replies.working && !replies.turns.length && <p className="text-xs text-muted">No replies in this session yet</p>}
          </div>
        )}
      </div>
      {loaded.state !== "loading" && <ReplyComposer sid={sid} target={replies?.target ?? null} />}
    </div>
  );
}
