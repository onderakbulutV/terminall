import { useState } from "react";
import { Button } from "./controls";

interface Props {
  label: string;
  help: string;
  saved: string;
  max: number;
  rows: number;
  placeholder: string;
  saveLabel: string;
  /** Offered when the text isn't this one ("Use the default"). */
  fallback?: string;
  onSave(text: string): void;
}

/** A text kept in the settings, edited in place and saved with a button (the draft survives redraws). */
export function TextSetting({ label, help, saved, max, rows, placeholder, saveLabel, fallback, onSave }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? saved;
  const dirty = text !== saved;
  return (
    <div>
      <p className="mb-2 text-[11px] leading-snug text-muted">{help}</p>
      <textarea aria-label={label} rows={rows} maxLength={max} spellCheck={false} placeholder={placeholder} value={text}
        onChange={(e) => setDraft(e.target.value)}
        className="w-full resize-y rounded-md border border-border bg-bar px-2.5 py-1.5 text-xs text-bright outline-none placeholder:text-faint focus:border-accent" />
      <div className="mt-1.5 flex items-center gap-3">
        <Button tone="primary" disabled={!dirty} onClick={() => { setDraft(null); onSave(text); }}>{saveLabel}</Button>
        {fallback !== undefined && text !== fallback && (
          <button type="button" onClick={() => setDraft(fallback)} className="cursor-pointer text-[11px] text-accent hover:underline">
            Use the default
          </button>
        )}
        <span className="ml-auto text-[11px] text-faint">{[...text].length} / {max}</span>
      </div>
    </div>
  );
}
