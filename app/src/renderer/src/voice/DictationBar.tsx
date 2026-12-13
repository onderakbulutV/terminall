import type { CSSProperties, Ref } from "react";
import { CheckIcon, CloseIcon } from "../components/icons";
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
        <CloseIcon className="size-3.5" />
      </button>
      {view.done && (
        <button type="button" className="dictation-button dictation-done" data-voice-control aria-label="Stop and put the words in"
          title="Done: put the words in the field" onClick={() => void voice.stop()} {...keepFocus}>
          <CheckIcon className="size-3.5" />
        </button>
      )}
    </div>
  );
}
