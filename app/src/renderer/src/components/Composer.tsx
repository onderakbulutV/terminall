import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { ArrowUpIcon, SpinnerIcon } from "./icons";

export interface ComposerProps {
  /** Takes the text box (for growing it, focusing it, and voice input). */
  boxRef(el: HTMLTextAreaElement | null): void;
  value: string;
  onChange(value: string): void;
  /** ⌘Enter or the send button. */
  onSubmit(): void;
  label: string;
  placeholder: string;
  disabled?: boolean;
  maxLength?: number;
  /** The fewest lines it shows (it grows with the text from there). */
  rows?: number;
  /** Voice input's look while the field is dictated into (useDictating). */
  dictating?: { className: string; style: CSSProperties | undefined };
  /** Submitting: the send button turns into a spinner. */
  busy?: boolean;
  /** Whether the send button works (else it is greyed). */
  canSubmit: boolean;
  /** What the send button does, for its tip and screen readers ("Draft tasks", "Send"); none: no send button (the
   *  form around it has its own). */
  submitLabel?: string;
  /** Under the text, on the left: choices that shape what is sent (a project, auto mode…). */
  tools?: ReactNode;
  /** Under the text, on the right before the microphone: a counter, a note. */
  status?: ReactNode;
  /** Just before the microphone: who answers (a model menu). */
  model?: ReactNode;
  /** The field's microphone (MicButton). */
  mic?: ReactNode;
  /** The key handler for anything besides submitting (e.g. a page's own keys). */
  isSubmitKey(e: KeyboardEvent<HTMLTextAreaElement>): boolean;
}

/** A message field as chat apps make it: one rounded box with the text on top (no border of its own, growing with the
 *  text) and a line of 32px controls under it: tools on the left (their first icon lines up with the text), then the
 *  model, the microphone and a round send button on the right. */
export function Composer(p: ComposerProps) {
  const dictating = p.dictating ?? { className: "", style: undefined };
  return (
    <div className={`composer rounded-2xl border border-border bg-panel px-3 pt-3 pb-3 shadow-sm transition-colors focus-within:border-accent/60 has-[.dictating]:border-accent ${
      p.disabled ? "opacity-60" : ""}`}>
      <textarea ref={p.boxRef} rows={p.rows ?? 1} value={p.value} maxLength={p.maxLength} disabled={p.disabled}
        aria-label={p.label} placeholder={p.placeholder} spellCheck
        onChange={(e) => p.onChange(e.target.value)}
        onKeyDown={(e) => { if (p.isSubmitKey(e)) { e.preventDefault(); if (p.canSubmit && !p.busy) p.onSubmit(); } }}
        className={`block w-full resize-none bg-transparent px-2 text-title text-bright outline-none placeholder:text-faint disabled:cursor-default ${dictating.className}`}
        style={dictating.style} />
      <div className="mt-3 flex h-8 items-center gap-1">
        <div className="flex min-w-0 items-center gap-1">{p.tools}</div>
        <span className="flex-1" />
        {p.status && <span className="shrink-0 px-2 text-body text-faint">{p.status}</span>}
        {p.model}
        {p.mic}
        {p.submitLabel && <button type="button" onClick={p.onSubmit} disabled={!p.canSubmit || p.busy || p.disabled}
          aria-label={p.submitLabel} title={`${p.submitLabel} (⌘Enter)`}
          className="ml-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-bg transition hover:brightness-110 disabled:cursor-default disabled:bg-border disabled:text-faint disabled:hover:brightness-100">
          {p.busy ? <SpinnerIcon className="size-4" /> : <ArrowUpIcon className="size-4" />}
        </button>}
      </div>
    </div>
  );
}
