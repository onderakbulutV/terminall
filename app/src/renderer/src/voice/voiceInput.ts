// The window's one recording controller, fed by Settings › Voice and drawn from the voice store.
import { notify } from "../store/toasts";
import { useSettings } from "../store/settings";
import { createVoice, type VoiceSnapshot } from "./controller";
import { deliver, selectedRow } from "./deliver";
import { focusedField } from "./fields";
import type { TextBox } from "./insertAtCursor";
import { languageName } from "./language";
import { messageField } from "./messageField";
import { announce, useVoice, type Target } from "./store";
import { pinTarget, type VoiceField } from "./target";
import { announcement } from "./wording";

function redraw(s: VoiceSnapshot<Target>): void {
  useVoice.setState(s.target ? { snapshot: s, last: s.target } : { snapshot: s });
  const said = announcement(s, languageName(useSettings.getState().view, s.locale));
  if (said) announce(said);
  if (s.phase === "ready" && s.message) {              // a short note once a recording ends ("Nothing was heard.")
    notify(s.message, "information", 4);
    voice.dismiss();
  }
}

const settings = () => useSettings.getState().view?.settings;

export const voice = createVoice<VoiceField<TextBox>, Target>({
  api: () => window.terminall.voice,
  locale: () => settings()?.voice_locale ?? "en-US",
  mode: () => settings()?.voice_mode ?? "toggle",
  pin: (field) => {
    const row = selectedRow();                         // the row selected now, when the recording starts
    return pinTarget(field ?? focusedField(), { selected: row?.sid ?? null, selectedName: row?.name ?? "", message: messageField });
  },
  onChange: redraw,
  onText: deliver,
});
