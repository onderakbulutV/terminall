import { useState } from "react";
import type { SessionRow } from "@shared/dashboard";
import { nextSend } from "./sendFlow";

/** The message field under the sessions: Enter types into the selected session, Enter again sends. */
export function MessageField({ target }: { target: SessionRow | null }) {
  const [text, setText] = useState("");
  const [staged, setStaged] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const send = () => {
    const step = nextSend(text, target, staged);
    setNote(step.note);
    if (step.kind === "refuse") return;
    window.terminall.terminals.write(step.terminal, step.data);
    if (step.kind === "type") {
      setText("");
      setStaged(target!.sid);
    } else {
      setStaged(null);
    }
  };

  return (
    <div className="shrink-0 border-t border-border px-3 py-2">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          aria-label="Message to the selected session"
          placeholder={target ? `Message ${target.name} — Enter, then Enter on the empty field` : "Select a session to write to it"}
          className="min-w-0 flex-1 rounded-md border border-border bg-bar px-2.5 py-1.5 text-xs text-bright outline-none placeholder:text-faint focus:border-accent"
        />
        <button type="button" onClick={send}
          className="cursor-pointer rounded-md border border-accent/50 bg-accent/15 px-3 py-1.5 text-xs text-bright hover:border-accent">
          {staged && !text.trim() && staged === target?.sid ? "Send" : "Type into session"}
        </button>
      </div>
      {note && <p className="mt-1 text-[11px] text-muted" aria-live="polite">{note}</p>}
    </div>
  );
}
