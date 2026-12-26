import type { Ref } from "react";
import { PROBLEM_TITLE, type DictationView } from "./dictationView";
import { keepFocus } from "./MicButton";
import type { VoiceProblem } from "./phases";
import { useVoice } from "./store";
import { voice } from "./voiceInput";

const BUTTON = "cursor-pointer rounded-md border px-2.5 py-1 text-body";

/** Into the same field, while it is there. */
function retry(): void {
  const field = useVoice.getState().last?.node;
  voice.dismiss();
  void voice.start(field && !field.gone?.() ? field : undefined);
}

/** Just above the field: why voice input didn't work, in the main process's own words, with Try again and Close. */
export function DictationProblem({ view, ref }: { view: DictationView; ref: Ref<HTMLElement> }) {
  return (
    <section ref={ref} className="dictation-problem" role="alert">
      <div className="mb-1 font-semibold text-bright">{PROBLEM_TITLE[view.state as VoiceProblem]}</div>
      <p className="mb-2 text-body leading-relaxed [overflow-wrap:anywhere] text-text">{view.message}</p>
      <div className="flex justify-end gap-1.5">
        <button type="button" data-voice-control onClick={retry} {...keepFocus}
          className={`${BUTTON} border-border text-text hover:border-border-focus hover:text-bright`}>Try again</button>
        <button type="button" data-voice-control onClick={() => voice.dismiss()} {...keepFocus}
          className={`${BUTTON} border-accent/50 bg-accent/15 text-bright hover:border-accent`}>Close</button>
      </div>
    </section>
  );
}
