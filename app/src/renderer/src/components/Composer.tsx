import { useRef, type MouseEvent, type ReactNode } from "react";
import type { TextBox } from "../voice/insertAtCursor";
import { MicButton } from "../voice/MicButton";
import type { VoiceField } from "../voice/target";
import { useDictating } from "../voice/useDictating";
import { voice as dictation } from "../voice/voiceInput";
import { ArrowUpIcon, SpinnerIcon, StopIcon } from "./icons";
import { isEnterSendKey, isSubmitKey } from "./submitKey";

export interface ComposerProps {
  /** Takes the text box (for growing it, focusing it, and voice input). */
  boxRef(el: HTMLTextAreaElement | null): void;
  value: string;
  onChange(value: string): void;
  label: string;
  placeholder: string;
  disabled?: boolean;
  maxLength?: number;
  /** The fewest lines it shows (it grows with the text from there). */
  rows?: number;
  /** The field voice input dictates into: it gets a microphone, and while it listens the send button stops it. */
  voice?: VoiceField<TextBox>;
  /** The send button and ⌘Enter (Enter too with `enterSends`); none: the form around it has its own button. */
  send?: {
    /** What it does, for its tip and screen readers ("Draft tasks", "Send"). */
    label: string;
    run(): void;
    /** Whether it works now (else it is greyed). */
    can: boolean;
    /** Under way: it turns into a spinner. */
    busy?: boolean;
    /** While the other side works: the button is a square that stops it. */
    stop?: { label: string; run(): void };
  };
  /** Under the text, on the left: what shapes what is sent (a + menu, auto mode…). */
  tools?: ReactNode;
  /** On the right, first: a counter, a note. */
  status?: ReactNode;
  /** On the right, before the microphone: who answers (a model menu). */
  model?: ReactNode;
  /** Enter sends and Shift+Enter starts a new line, as in a chat (else Enter is a new line and ⌘Enter sends). */
  enterSends?: boolean;
}

/** A message field as chat apps make it: one rounded box with the text on top (no border of its own, growing with the
 *  text) and a line of 32px controls under it: tools on the left (their first icon lines up with the text), then the
 *  model, the microphone and a round send button on the right. While its voice input listens, the microphone stays
 *  lit and the send button is a square that stops it. */
export function Composer(p: ComposerProps) {
  const dictating = useDictating(p.voice);
  const text = useRef<HTMLTextAreaElement | null>(null);
  // a press anywhere in the box but on a control puts the cursor in the text, at its end
  const focusText = (e: MouseEvent) => {
    const area = text.current;
    if (!area || p.disabled || e.target === area || (e.target as Element).closest("button, a, input, select, textarea, [role=menu]")) return;
    e.preventDefault();
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  };
  const send = p.send;
  const submit = () => { if (send && send.can && !send.busy) send.run(); };
  return (
    <div onMouseDown={focusText} className={`composer cursor-text rounded-2xl border border-border bg-panel px-3 pt-3 pb-3 shadow-sm transition-colors focus-within:border-accent/60 has-[.dictating]:border-accent ${
      p.disabled ? "opacity-60" : ""}`}>
      <textarea ref={(el) => { text.current = el; p.boxRef(el); }} rows={p.rows ?? 1} value={p.value} maxLength={p.maxLength} disabled={p.disabled}
        aria-label={p.label} placeholder={p.placeholder} spellCheck
        onChange={(e) => p.onChange(e.target.value)}
        onKeyDown={(e) => {
          const key = { ...e, isComposing: e.nativeEvent.isComposing };
          if (send && (p.enterSends ? isEnterSendKey(key) : isSubmitKey(key))) { e.preventDefault(); submit(); }
        }}
        className={`block w-full resize-none bg-transparent px-2 text-title text-bright outline-none placeholder:text-faint disabled:cursor-default ${dictating.className}`}
        style={dictating.style} />
      <div className="mt-3 flex h-8 items-center gap-1">
        <div className="flex min-w-0 items-center gap-1">{p.tools}</div>
        <span className="flex-1" />
        {p.status && <span className="shrink-0 px-2 text-body text-faint">{p.status}</span>}
        {p.model}
        {p.voice && <MicButton field={p.voice} />}
        {send && (dictating.on ? (
          <RoundButton label="Stop dictating" onClick={() => void dictation.stop()}><StopIcon className="size-3.5" /></RoundButton>
        ) : send.stop && !p.value.trim() ? (
          <RoundButton label={send.stop.label} onClick={send.stop.run}><StopIcon className="size-3.5" /></RoundButton>
        ) : (
          <RoundButton label={send.label} disabled={!send.can || send.busy || p.disabled} onClick={submit}>
            {send.busy ? <SpinnerIcon className="size-4" /> : <ArrowUpIcon className="size-4" />}
          </RoundButton>
        ))}
      </div>
    </div>
  );
}

function RoundButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={`${label} (⌘Enter)`}
      onMouseDown={(e) => e.preventDefault()}
      className="ml-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-bg transition hover:brightness-110 disabled:cursor-default disabled:bg-border disabled:text-faint disabled:hover:brightness-100">
      {children}
    </button>
  );
}
