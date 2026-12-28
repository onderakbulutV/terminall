import { useState } from "react";
import { useSettings } from "../store/settings";
import { goOnWithUpdate, lookForUpdate, useUpdate } from "../updates/updates";
import { barText, settingsText } from "../updates/updateWords";
import { Button, Field, Group, Toggle } from "./controls";

/** Settings › General, Updates: this version, looking for a newer one, and whether terminALL looks by itself. */
export function UpdateSettings({ automatic }: { automatic: boolean }) {
  const state = useUpdate((s) => s.state);
  const change = useSettings((s) => s.change);
  const [said, setSaid] = useState("");        // what a check found, said here: a toast would be behind Settings
  if (!state) return null;
  const waits = state.phase === "checking" || state.phase === "downloading", next = !waits && barText(state);
  return (
    <Group title="Updates">
      <Field name={`terminALL ${state.current}`}>
        <span className="text-body text-muted">{settingsText(state) || said}</span>
        {state.phase !== "off" && (
          <Button tone={next ? "primary" : "plain"} disabled={waits} onClick={() => void (next ? goOnWithUpdate() : lookForUpdate().then(({ text }) => setSaid(text)))}>
            {next || "Check for updates"}
          </Button>
        )}
      </Field>
      <Field name="Check for updates automatically" help="Once a day, terminALL asks GitHub which version is the newest. Nothing is downloaded until you choose to.">
        <Toggle on={automatic} label="Check for updates automatically" onChange={(check_updates) => void change({ check_updates })} />
      </Field>
    </Group>
  );
}
