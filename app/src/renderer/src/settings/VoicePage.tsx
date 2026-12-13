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
        <Field name="Language" help="The language you dictate in. If it isn't downloaded for dictation yet, download it under System Settings › Keyboard › Dictation.">
          <Segmented<VoiceLocale> label="Language" items={view.voice.locales.map((l) => [l.id, l.label])}
            value={view.settings.voice_locale} onChange={(voice_locale) => void change({ voice_locale })} />
        </Field>
        <Field name="Shortcut ⌃⇧V" help="Press to start and stop: press once to listen and again to stop. Hold to talk: it listens while you hold the keys and stops when you let go.">
          <Segmented<VoiceMode> label="Shortcut" items={view.voice.modes.map((m) => [m, MODE_LABELS[m] ?? m])}
            value={view.settings.voice_mode} onChange={(voice_mode) => void change({ voice_mode })} />
        </Field>
      </Group>
      <Note>
        Your voice is turned into text on this Mac and never sent to a server. The microphone button next to a field's Send
        button starts and stops it, and the words go into that field; ⌃⇧V puts them where the cursor was when you started.
        Either way you edit and send them: nothing is sent by voice. Esc, Cancel, or switching to another app, cancels.
        While it listens, the field shows it: a bar at its right end follows your voice and shows the newest words heard,
        with Cancel and Done.
      </Note>
    </>
  );
}
