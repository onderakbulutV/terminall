import "./voice.css";
import { Dictation } from "./Dictation";
import { useVoice } from "./store";
import { useVoiceKeys } from "./useVoiceKeys";
import { VoiceOffer } from "./VoiceOffer";

/** Voice input's part of the window, above the views: its keys, dictation in the field, the kept words, and
 *  what a screen reader hears (each field's microphone and the bar show the rest). */
export function VoiceLayer() {
  useVoiceKeys();
  const said = useVoice((s) => s.said);
  return (
    <>
      <span className="sr-only" aria-live="polite" role="status">{said}</span>
      <Dictation />
      <VoiceOffer />
    </>
  );
}
