// What voice input can be set to: its language and how the ⌃⇧V key works. Settings and the page read these.

/** The languages voice input understands, by the locale the recognizer is made for. */
export const LOCALES = { "en-US": "English", "tr-TR": "Turkish" } as const;
export type VoiceLocale = keyof typeof LOCALES;

/** "toggle": ⌃⇧V starts and stops; "push": listen while ⌃⇧V is held. */
export const VOICE_MODES = ["toggle", "push"] as const;
export type VoiceMode = (typeof VOICE_MODES)[number];

export const DEFAULT_VOICE = { voiceLocale: "en-US" as VoiceLocale, voiceMode: "toggle" as VoiceMode };

export const isVoiceLocale = (value: unknown): value is VoiceLocale =>
  typeof value === "string" && Object.hasOwn(LOCALES, value);

export const isVoiceMode = (value: unknown): value is VoiceMode =>
  typeof value === "string" && (VOICE_MODES as readonly string[]).includes(value);

/** The choices Settings shows, in the shape the page expects ({ locales: [{ id, label }], modes }). */
export function voiceOptions(): { locales: { id: VoiceLocale; label: string }[]; modes: VoiceMode[] } {
  const locales = Object.entries(LOCALES).map(([id, label]) => ({ id: id as VoiceLocale, label }));
  return { locales, modes: [...VOICE_MODES] };
}

/** The locale a recording starts in: the one asked for, or the saved one when none was asked for.
 *  Whatever comes back is still checked when the recording starts. */
export function pickLocale(requested: unknown, saved: unknown): unknown {
  if (typeof requested === "string" && requested) return requested;
  return isVoiceLocale(saved) ? saved : DEFAULT_VOICE.voiceLocale;
}
