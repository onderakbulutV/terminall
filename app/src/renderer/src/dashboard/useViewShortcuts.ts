import { useEffect } from "react";
import { usePalette } from "../store/palette";
import { lettersFree, useTabs } from "../store/tabs";
import { viewKey } from "./viewShortcuts";

/** Is the key going into something the user types in (a field, a terminal)? */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.closest(".xterm") !== null;
}

/** The views' one-letter keys while the dashboard is shown, with no view or palette over it. */
export function useViewShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const busy = usePalette.getState().open || !lettersFree(useTabs.getState());
      const run = viewKey(e, { typing: isTyping(e.target), busy });
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
