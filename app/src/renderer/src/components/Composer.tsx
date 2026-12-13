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
  /** The field's microphone (MicButton). */
  mic?: ReactNode;
  /** The key handler for anything besides submitting (e.g. a page's own keys). */
  isSubmitKey(e: KeyboardEvent<HTMLTextAreaElement>): boolean;
}

/** A message field as chat apps make it: one rounded box with the text on top (no border of its own, growing with the
 *  text) and a line of tools under it, the microphone and a round send button on the right. */
export function Composer(p: ComposerProps) {
  const dictating = p.dictating ?? { className: "", style: undefined };
  return (
    <div className={`composer rounded-2xl border border-border bg-panel px-4 pt-3 pb-2.5 shadow-sm transition-colors focus-within:border-accent/60 has-[.dictating]:border-accent ${
      p.disabled ? "opacity-60" : ""}`}>
      <textarea ref={p.boxRef} rows={p.rows ?? 1} value={p.value} maxLength={p.maxLength} disabled={p.disabled}
        aria-label={p.label} placeholder={p.placeholder} spellCheck
        onChange={(e) => p.onChange(e.target.value)}
        onKeyDown={(e) => { if (p.isSubmitKey(e)) { e.preventDefault(); if (p.canSubmit && !p.busy) p.onSubmit(); } }}
        className={`block w-full resize-none bg-transparent text-title text-bright outline-none placeholder:text-faint disabled:cursor-default ${dictating.className}`}
        style={dictating.style} />
      <div className="mt-2.5 flex min-h-8 items-center gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">{p.tools}</div>
        <span className="flex-1" />
        {p.status && <span className="shrink-0 text-body text-faint">{p.status}</span>}
        {p.mic}
        {p.submitLabel && <button type="button" onClick={p.onSubmit} disabled={!p.canSubmit || p.busy || p.disabled}
          aria-label={p.submitLabel} title={`${p.submitLabel} (⌘Enter)`}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-bg transition hover:brightness-110 disabled:cursor-default disabled:bg-border disabled:text-faint disabled:hover:brightness-100">
          {p.busy ? <SpinnerIcon className="size-4" /> : <ArrowUpIcon className="size-4" />}
        </button>}
      </div>
    </div>
  );
}

/** A quiet choice on a composer's tool line: a borderless select that looks like a button. */
export const composerSelect = "h-8 max-w-56 cursor-pointer truncate rounded-lg border border-transparent bg-transparent px-2 text-body text-muted outline-none hover:bg-row-hover hover:text-bright focus-visible:border-border-focus";
