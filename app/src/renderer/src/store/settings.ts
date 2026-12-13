import { create } from "zustand";
import type { SettingsView, WindowSettings } from "@shared/settings";
import { applyAppearance } from "../theme/applyAppearance";
import { notify } from "./toasts";

interface SettingsStore {
  /** null until loaded from the main process. */
  view: SettingsView | null;
  /** Loads the settings and puts the saved look on the page; the problems found reading them are shown once. */
  load(): Promise<void>;
  /** Saves through the main process, which drops anything invalid; the window then uses what was kept.
   *  False when nothing could be saved. */
  save(next: WindowSettings): Promise<boolean>;
  /** Saves one part of the settings. */
  change(part: Partial<WindowSettings>): Promise<boolean>;
}

/** The window's settings (Settings › …), as the main process last saved them. */
export const useSettings = create<SettingsStore>()((set, get) => ({
  view: null,
  load: async () => {
    const view = await window.terminall.settings.load();
    set({ view });
    applyAppearance(view.settings.appearance, view.fontSizes);
    for (const p of view.problems) notify(p, "warning", 8);
  },
  save: async (next) => {
    const result = await window.terminall.settings.save(next);
    if ("error" in result) {
      notify(result.error, "error", 8);
      return false;
    }
    const view = get().view;
    if (view) set({ view: { ...view, settings: result.settings } });
    applyAppearance(result.settings.appearance, view?.fontSizes);
    for (const p of result.problems) notify(p, "warning", 6);
    return true;
  },
  change: (part) => {
    const view = get().view;
    return view ? get().save({ ...view.settings, ...part }) : Promise.resolve(false);
  },
}));
