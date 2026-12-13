import type { SettingsView, VoiceLocale, VoiceMode } from "@shared/settings";
import { useSettings } from "../store/settings";
import { Field, Group, Note, Segmented } from "./controls";

const MODE_LABELS: Record<VoiceMode, string> = { toggle: "Press to start and stop", push: "Hold to talk" };

/** Settings › Voice: the language and how ⌃⇧V works. */
export function VoicePage({ view }: { view: SettingsView }) {
  const change = useSettings((s) => s.change);
  return (
    <>
      <Group>
        <Field name="Language" help="Download it first under System Settings › Keyboard › Dictation.">
          <Segmented<VoiceLocale> label="Language" items={view.voice.locales.map((l) => [l.id, l.label])}
            value={view.settings.voice_locale} onChange={(voice_locale) => void change({ voice_locale })} />
        </Field>
        <Field name="Shortcut ⌃⇧V" help="Press once to start and again to stop, or hold the keys while you talk.">
          <Segmented<VoiceMode> label="Shortcut" items={view.voice.modes.map((m) => [m, MODE_LABELS[m] ?? m])}
            value={view.settings.voice_mode} onChange={(voice_mode) => void change({ voice_mode })} />
        </Field>
      </Group>
      <Note>Recognised on this Mac; nothing is sent by voice. Esc cancels.</Note>
    </>
  );
}
