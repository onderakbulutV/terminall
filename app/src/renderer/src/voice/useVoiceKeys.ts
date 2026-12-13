import { useEffect } from "react";
import { voice } from "./voiceInput";

/** ⌃⇧V and, while a recording runs, Esc, before every other key handler (the palette, the views, the fields and
 *  the terminals). Leaving the window cancels: a key release can't arrive once the window is left. */
export function useVoiceKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (voice.key(e.type as "keydown" | "keyup", e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const onBlur = (e: FocusEvent) => {
      if (e.target === window) voice.blur();           // a field's own blur doesn't count
    };
    const onHidden = () => {
      if (document.hidden) voice.blur();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, []);
}
