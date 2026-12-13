// The name of the language a recording is in ("English"), from Settings › Voice's list.
import type { SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";

const FALLBACK: Record<string, string> = { "en-US": "English", "tr-TR": "Turkish" };

/** `locale`'s name; none: the language chosen in Settings. */
export function languageName(view: SettingsView | null, locale?: string): string {
  const id = locale || view?.settings.voice_locale || "en-US";
  return view?.voice.locales.find((l) => l.id === id)?.label ?? FALLBACK[id] ?? id;
}

export const useLanguageName = (locale?: string): string => useSettings((s) => languageName(s.view, locale));
