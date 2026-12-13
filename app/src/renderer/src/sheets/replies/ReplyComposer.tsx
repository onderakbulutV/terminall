import { useEffect, useRef, useState } from "react";
import type { ReplyTarget } from "@shared/queries";
import { noteSent } from "../../dashboard/noteSent";
import { useComposer } from "../../store/composer";
import { notify } from "../../store/toasts";
import { MicButton } from "../../voice/MicButton";
import { useDictating } from "../../voice/useDictating";
import { BUSY_NOTE, cardGoingTo } from "../agent/cardSending";
import { clearAfter, isSubmitKey } from "../agent/requestRules";
import { useGrow } from "../agent/ui";
import { nextReply, oneLineReply, replyAction, replyInfo } from "./replyFlow";
import { replyField, setRepliesOpen, useReplyDrafts } from "./replyField";

/** The reply field under a session's replies: ⌘Enter types the text into that session's input box, and ⌘Enter again
 *  on the empty field submits it (whichever row is selected on the dashboard). `target`: null once the session is
 *  no longer listed (the draft stays). */
export function ReplyComposer({ sid, target }: { sid: string; target: ReplyTarget | null }) {
  const text = useReplyDrafts((s) => s.drafts[sid] ?? "");
  const setDraft = useReplyDrafts((s) => s.setDraft);
  const typedFor = useComposer((s) => s.typedFor);
  const [note, setNote] = useState("");
  const [info, setInfo] = useState(false);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const name = useRef(target?.name ?? "this session");
  name.current = target?.name ?? name.current;
  const field = replyField(sid, () => name.current);
  const dictating = useDictating(field);
  const sending = useRef(false);            // a second send while the first is still on its way does nothing
  useGrow(box, text);
  useEffect(() => {
    setRepliesOpen(sid);
    return () => setRepliesOpen(null);
  }, [sid]);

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
    const sent = text, to = sid;                          // what was sent, and where, whatever changes meanwhile
    const step = nextReply(sent, target, useComposer.getState().typedFor);
    if (step.kind === "refuse") {
      setNote(step.note);
      notify(step.note, "warning", 5);
      return;
    }
    if (await cardGoingTo(to)) {                          // an approved task card is being typed into it: wait
      setNote(BUSY_NOTE);
      notify(BUSY_NOTE, "warning", 5);
      return;
    }
    setNote(step.note);
    window.terminall.terminals.write(step.terminal, step.data);
    noteSent(to, step.kind, oneLineReply(sent));
    if (step.kind === "type") {
      if (clearAfter(sent, useReplyDrafts.getState().drafts[to] ?? "")) useReplyDrafts.getState().setDraft(to, "");
      useComposer.getState().setTypedFor(to);
    } else {
      useComposer.getState().setTypedFor(null);
    }
  };

  const where = target ? `→ ${target.name} · ${target.provider}${target.tty ? ` · ${target.tty}` : ""}` : "";
  const unavailable = !target ? "This session is no longer listed, so nothing can be sent. Your text is kept."
    : !target.live ? `${target.name} is closed.`
    : !target.terminal ? `${target.name} runs outside terminALL, so nothing can be typed into it from here.` : "";
  return (
    <div className="shrink-0 border-t border-border bg-panel px-4 py-2">
      <textarea ref={(el) => { box.current = el; field.box.current = el; }} rows={1} spellCheck value={text}
        onChange={(e) => setDraft(sid, e.target.value)}
        onKeyDown={(e) => {
          if (isSubmitKey({ ...e, isComposing: e.nativeEvent.isComposing })) {
            e.preventDefault();
            void send();
          }
        }}
        aria-label={`Reply to ${name.current}`} aria-describedby="reply-info" placeholder={`Reply to ${target?.provider ?? "the session"}`}
        className={`w-full resize-none rounded-md border border-border bg-bar px-2.5 py-1.5 text-xs text-bright outline-none placeholder:text-faint focus:border-accent ${dictating.className}`}
        style={dictating.style} />
      <div className="mt-1 flex items-center gap-2 text-[11px]">
        <button type="button" aria-expanded={info} aria-controls="reply-info" title="Where this goes and how it is sent"
          onClick={() => setInfo(!info)} className="cursor-pointer rounded px-1.5 py-0.5 text-muted hover:bg-row-hover hover:text-bright">
          Info ⓘ
        </button>
        <span className="truncate text-text">{where}</span>
        <span className="text-faint">Enter: new line · ⌘Enter: send</span>
        <span className="min-w-0 flex-1 truncate text-muted" aria-live="polite">{unavailable || note}</span>
        <MicButton field={field} />
        <button type="button" onClick={() => void send()} disabled={Boolean(unavailable)}
          className="cursor-pointer rounded-md border border-accent/50 bg-accent/15 px-3 py-1 text-xs text-bright hover:border-accent disabled:cursor-default disabled:opacity-50">
          {replyAction(text, sid, typedFor)}
        </button>
      </div>
      <ul id="reply-info" hidden={!info} className="mt-1 list-disc pl-5 text-[11px] text-muted">
        {replyInfo(name.current).map((line) => <li key={line}>{line}</li>)}
      </ul>
    </div>
  );
}
