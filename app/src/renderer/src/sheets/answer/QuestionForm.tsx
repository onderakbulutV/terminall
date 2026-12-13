import { useEffect, useRef, useState } from "react";
import type { QuestionView } from "@shared/questions";
import { notify } from "../../store/toasts";
import { ANSWER_HELP, armedText, moveChoice, pickAnswer, unavailableText, type Armed } from "./answerLogic";
import { Choices } from "./Choices";

const CLEAR_STATUS_MS = 3000;

interface Props {
  sid: string;
  view: QuestionView;
  /** An answer was sent (the view then closes quietly once the question is gone). */
  onAnswered(): void;
}

/** One question: its text, its choices and the line under them. ↑/↓ or 1–9 choose, Enter arms the choice and Enter
 *  again answers; a row that takes text shows a field for it. A new question gets a new form (keyed by it). */
export function QuestionForm({ sid, view, onAnswered }: Props) {
  const [active, setActive] = useState(view.cursor);
  const [armed, setArmed] = useState<Armed | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const row = view.rows[active];
  const takesText = Boolean(row?.text && row.available);

  useEffect(() => {
    mounted.current = true;
    box.current?.focus();
    return () => { mounted.current = false; };
  }, []);

  const select = (i: number) => {
    const index = moveChoice(i, 0, view.rows.length);
    setActive(index);
    if (armed && armed.row !== index) setArmed(null);
    setStatus(view.rows[index].available ? "" : unavailableText(view.rows[index]));
  };

  const pick = async (index = active) => {
    const choice = view.rows[index];
    const answer = choice.text && choice.available ? text.trim() : "";
    const fingerprint = view.fingerprint;                // what this answer is for, before any await
    if (choice.available && choice.text && !answer) {
      field.current?.focus();
      setStatus("Type your answer first");
      return;
    }
    const step = pickAnswer({ armed, sending }, { row: index, text: answer, fingerprint, available: choice.available });
    setArmed(step.armed);
    if (step.action === "unavailable") return setStatus(unavailableText(choice));
    if (step.action === "sending") return setStatus("answering… (already sent)");
    if (step.action === "arm") return setStatus("");
    setSending(fingerprint);
    setStatus("answering…");
    const result = await window.terminall.answers.answer({ sid, fingerprint, row: index, text: answer });
    notify(result.message, result.severity, result.ok ? 4 : 7);
    if (!mounted.current) return;                        // closed, or another question now
    if (!result.ok) {
      setSending(null);
      setStatus("");
      return;
    }
    onAnswered();
    setTimeout(() => {                                   // still open: the answer was refused or there is a next step
      if (!mounted.current) return;
      setSending(null);
      setStatus("");
    }, CLEAR_STATUS_MS);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const typing = e.target === field.current;
    if (e.key === "Escape" && typing) box.current?.focus();
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) void pick();
    else if (typing) return;                             // the text field keeps its keys
    else if (e.key === "Tab") { /* focus stays in the view */ }
    else if (e.key === "ArrowDown") select(active + 1);
    else if (e.key === "ArrowUp") select(active - 1);
    else if (/^[1-9]$/.test(e.key) && Number(e.key) <= view.rows.length) select(Number(e.key) - 1);
    else return;
    e.preventDefault();
  };

  const shown = status || (armed ? armedText(view.rows[armed.row]) : "");
  return (
    <div ref={box} tabIndex={-1} onKeyDown={onKeyDown} className="mx-auto flex max-w-3xl flex-col gap-3 p-4 outline-none">
      <div>
        <p className="text-sm font-medium text-bright">{view.title}</p>
        <p className="text-[11px] text-faint">{ANSWER_HELP}</p>
      </div>
      <div className="rounded-lg border border-border bg-panel px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap">
        {view.context.map((line, i) => (
          <p key={i} className={i === 0 || i === view.context.length - 1 ? "font-semibold text-bright" : "text-text"}>{line}</p>
        ))}
      </div>
      <Choices rows={view.rows} active={active} onPick={(i) => { select(i); void pick(i); }} />
      {/* always there (hidden unless the row takes text), so picking such a row can focus it at once */}
      <input ref={field} type="text" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} hidden={!takesText}
        placeholder="Your answer — Enter, then Enter again to send"
        className="rounded-md border border-border bg-bg px-3 py-1.5 text-sm text-bright outline-none placeholder:text-faint focus:border-border-focus" />
      <p className="min-h-5 text-xs text-muted">{shown}</p>
    </div>
  );
}
