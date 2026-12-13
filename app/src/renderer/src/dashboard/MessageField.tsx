import { useRef, useState } from "react";
import type { SessionRow } from "@shared/dashboard";
import { CommandField } from "../composer/CommandField";
import { ModeTabs } from "../composer/ModeTabs";
import { stagedProblem } from "../composer/staging";
import { useFocusRequest } from "../composer/useFocusRequest";
import { useComposer } from "../store/composer";
import { BUSY_NOTE, cardGoingTo } from "../sheets/agent/cardSending";
import { notify } from "../store/toasts";
import { messageField, setMessageBox } from "../voice/messageField";
import { MicButton } from "../voice/MicButton";
import { useDictating } from "../voice/useDictating";
import { noteSent } from "./noteSent";
import { nextSend } from "./sendFlow";

/** The field under the sessions, in two modes: Write to session (Enter types into the selected session, Enter
 *  again sends) and Terminall command. */
export function MessageField({ target }: { target: SessionRow | null }) {
  const mode = useComposer((s) => s.mode);
  return (
    <div className="shrink-0 border-t border-border px-3 py-2">
      <ModeTabs />
      {mode === "command" ? <CommandField selected={target} /> : <SessionField target={target} />}
    </div>
  );
}

function SessionField({ target }: { target: SessionRow | null }) {
  const text = useComposer((s) => s.message);
  const setText = useComposer((s) => s.setMessage);
  // the session whose input box got the last typed text and still waits for the second Enter
  const typedFor = useComposer((s) => s.typedFor);
  const setTypedFor = useComposer((s) => s.setTypedFor);
  const [note, setNote] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useFocusRequest(field);
  const dictating = useDictating(messageField);
  const sending = useRef(false);            // a second Enter while the first is still on its way does nothing

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      await sendNow();
    } finally {
      sending.current = false;
    }
  };

  const sendNow = async () => {
    // text put in the field from the Library goes only to the row it was checked for
    const problem = stagedProblem(useComposer.getState().staged, text, target?.sid ?? null);
    if (problem) {
      notify(problem, "warning", 6);
      return;
    }
    const step = nextSend(text, target, typedFor);
    if (step.kind === "refuse") {
      setNote(step.note);
      return;
    }
    const sid = target!.sid, sent = text;                 // what was sent, and where, whatever changes meanwhile
    if (await cardGoingTo(sid)) {                          // an approved task card is being typed into it: wait
      setNote(BUSY_NOTE);
      notify(BUSY_NOTE, "warning", 5);
      return;
    }
    setNote(step.note);
    window.terminall.terminals.write(step.terminal, step.data);
    noteSent(sid, step.kind, sent);
    if (step.kind === "type") {
      if (useComposer.getState().message === sent) setText("");
      setTypedFor(sid);
    } else {
      setTypedFor(null);
    }
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <input
          ref={(box) => {
            field.current = box;
            setMessageBox(box);
          }}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          aria-label="Message to the selected session"
          placeholder={target ? `Message ${target.agent === "codex" ? "Codex" : "Claude Code"} — Enter, then Enter on the empty field` : "Select a session to write to it"}
          className={`min-w-0 flex-1 rounded-md border border-border bg-bar px-2.5 py-1.5 text-xs text-bright outline-none placeholder:text-faint focus:border-accent ${dictating.className}`}
          style={dictating.style}
        />
        <MicButton field={messageField} />
        <button type="button" onClick={() => void send()}
          className="cursor-pointer rounded-md border border-accent/50 bg-accent/15 px-3 py-1.5 text-xs text-bright hover:border-accent">
          {typedFor && !text.trim() && typedFor === target?.sid ? "Send" : "Type into session"}
        </button>
      </div>
      {note && <p className="mt-1 text-[11px] text-muted" aria-live="polite">{note}</p>}
    </>
  );
}
