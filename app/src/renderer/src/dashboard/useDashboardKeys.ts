import { useEffect } from "react";
import { cancelClose } from "../composer/cancelClose";
import { openAgent } from "../sheets/agent/openAgent";
import { openLibrary, openPresets } from "../sheets/openWorkViews";
import { useComposer } from "../store/composer";
import { usePalette } from "../store/palette";
import { useSheet } from "../store/sheet";
import { useTabs } from "../store/tabs";
import { dashboardKey, isTypingTarget, type DashboardKey } from "./dashboardKeys";

const RUN: Record<DashboardKey, () => void> = {
  library: openLibrary,
  presets: openPresets,
  agent: () => openAgent(),
  command: () => {
    const composer = useComposer.getState();
    composer.setMode("command");
    if (!composer.command) composer.setCommand("/");
  },
  cancel: () => void cancelClose(),
};

/** Listens for the dashboard's own keys (s: Library, p: presets, g: General Agent Chat, /: Terminall command, Esc: drop a waiting /close). */
export function useDashboardKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const free = useTabs.getState().dashboard && !useSheet.getState().sheet && !usePalette.getState().open;
      const target = e.target instanceof Element ? e.target : null;
      const action = dashboardKey(e.key, { free, typing: isTypingTarget(target), modified: e.metaKey || e.ctrlKey || e.altKey });
      if (!action) return;
      e.preventDefault();
      RUN[action]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
