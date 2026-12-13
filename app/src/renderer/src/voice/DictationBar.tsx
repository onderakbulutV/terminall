import type { CSSProperties, Ref } from "react";
import { barWords, type DictationView } from "./dictationView";
import { keepFocus } from "./MicButton";
import { voice } from "./voiceInput";

/** Inside the field being dictated into, at its right end: a live level, the newest words heard, Cancel and Done. */
export function DictationBar({ view, language, ref }: { view: DictationView; language: string; ref: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className="dictation-bar" role="group" aria-label="Voice input" style={{ "--level": view.level } as CSSProperties}>
      <span className="dictation-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      <span className={`dictation-words${view.partial ? "" : " hint"}`}>{barWords(view, language)}</span>
      <button type="button" className="dictation-button" data-voice-control aria-label="Cancel dictation"
        title="Cancel: drop what was heard (Esc)" onClick={() => voice.cancel()} {...keepFocus}>
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
      </button>
      {view.done && (
        <button type="button" className="dictation-button dictation-done" data-voice-control aria-label="Stop and put the words in"
          title="Done: put the words in the field" onClick={() => void voice.stop()} {...keepFocus}>
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.5 8.5l3 3 6-7" /></svg>
        </button>
      )}
    </div>
  );
}
