import { useEffect } from "react";
import { showField } from "./fields";
import type { TextBox } from "./insertAtCursor";
import { useSettings } from "../store/settings";
import { useLanguageName } from "./language";
import { isRunning } from "./phases";
import { useVoice } from "./store";
import type { VoiceField } from "./target";
import { voice } from "./voiceInput";
import { micView } from "./wording";

/** Keeps the cursor in the field being dictated into, and Enter or Space on the button out of the page's keys. */
export const keepFocus = {
  onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") e.stopPropagation();
  },
};

/** A field's microphone, just before its Send button: a click dictates into `field` (wherever the cursor was),
 *  and again stops. Pressed while that field is being dictated into. */
export function MicButton({ field }: { field: VoiceField<TextBox> }) {
  const snapshot = useVoice((s) => s.snapshot);
  const savedMode = useSettings((s) => s.view?.settings.voice_mode ?? "toggle");
  // a recording keeps the language and mode it started with; otherwise the tip says what Settings › Voice says now
  const running = isRunning(snapshot.phase);
  const language = useLanguageName(running ? snapshot.locale : undefined);
  const view = micView(running ? snapshot : { ...snapshot, mode: savedMode }, field, language);
  useEffect(() => showField(field), [field]);

  const click = () => {
    if (!voice.running()) {
      const box = field.element();
      if (!box || box.disabled) return;
      box.focus();
    }
    void voice.click(field);
  };

  return (
    <button type="button" className="field-mic" data-voice-control aria-pressed={view.pressed} data-state={view.state}
      aria-label={view.label} title={view.title} onClick={click} {...keepFocus}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
      </svg>
    </button>
  );
}
