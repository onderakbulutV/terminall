import { useEffect, useState } from "react";
import type { OptionRow, OverrideSection, OverrideValue, SettingsView } from "@shared/settings";
import { useSettings } from "../store/settings";
import { notify } from "../store/toasts";
import { Actions, Button, Field, Group, inputClass, Note, Select, Toggle } from "./controls";
import { isChanged, overrideValue, readNumber, shownValue, withOverride } from "./values";
import { PlayIcon, UndoIcon } from "../components/icons";

/** Settings › Notifications and › Alerts. The values start as config.toml's; a change here is saved for this
 *  window, and setting it back to config.toml's value forgets it. */
export function OverridesPage({ view, section }: { view: SettingsView; section: OverrideSection }) {
  const save = useSettings((s) => s.save);
  const settings = view.settings;
  const set = (key: string, value: OverrideValue) => void save(withOverride(settings, section, key, value));
  const enabled = view.options.notifications.find((r) => r.key === "enabled");
  const notifyOff = enabled ? !(enabled.locked ? enabled.lockedValue : overrideValue(settings, "notifications", enabled)) : false;
  return (
    <>
      <Group>
        {view.options[section].map((row) => {
          const value = row.locked ? row.lockedValue ?? row.base : overrideValue(settings, section, row);
          const disabled = row.locked || (section === "notifications" && row.key !== "enabled" && notifyOff);
          return (
            <Field key={row.key} name={row.label} help={row.help} disabled={disabled}>
              <Control row={row} value={value} disabled={disabled} sounds={view.sounds} onChange={(v) => set(row.key, v)} />
              {row.locked && <span className="text-body text-muted">off for this run</span>}
              {!row.locked && isChanged(settings, section, row.key) && (
                <button type="button" title="Back to config.toml's value" onClick={() => set(row.key, row.base)}
                  className="flex cursor-pointer items-center gap-1 text-body text-accent hover:underline"><UndoIcon />{shownValue(row, row.base)}</button>
              )}
            </Field>
          );
        })}
      </Group>
      <Actions>
        {section === "notifications" && <TestButton />}
        {Object.keys(settings.overrides[section] ?? {}).length > 0 && (
          <Button onClick={() => void save({ ...settings, overrides: { ...settings.overrides, [section]: {} } })}>Use config.toml's values</Button>
        )}
      </Actions>
      <Note>Changes here apply to this window. The terminal dashboard reads config.toml.</Note>
    </>
  );
}

function TestButton() {
  const test = async () => {
    const r = await window.terminall.settings.testNotification();
    notify(r.sent ? "Sent — it should appear in the corner of the screen" : `Not sent: ${r.reason || "unknown reason"}`,
      r.sent ? "information" : "warning", 5);
  };
  return <Button onClick={() => void test()}>Send a test notification</Button>;
}

interface ControlProps {
  row: OptionRow;
  value: OverrideValue;
  disabled: boolean;
  sounds: string[];
  onChange(value: OverrideValue): void;
}

function Control({ row, value, disabled, sounds, onChange }: ControlProps) {
  if (row.kind === "bool") return <Toggle label={row.label} on={Boolean(value)} disabled={disabled} onChange={onChange} />;
  if (row.kind === "sound") return <SoundPicker value={String(value)} sounds={sounds} disabled={disabled} onChange={onChange} />;
  return <NumberInput row={row} value={Number(value)} disabled={disabled} onChange={onChange} />;
}

function SoundPicker({ value, sounds, disabled, onChange }: { value: string; sounds: string[]; disabled: boolean; onChange(v: string): void }) {
  const names = ["", ...sounds, ...(value && !sounds.includes(value) ? [value] : [])];   // a sound from config.toml stays selectable
  const play = (name: string) => name && window.terminall.settings.playSound(name);
  return (
    <>
      <Select aria-label="Sound" value={value} disabled={disabled} onChange={(e) => { play(e.target.value); onChange(e.target.value); }}>
        {names.map((n) => <option key={n} value={n}>{n || "None (silent)"}</option>)}
      </Select>
      <Button title="Play" aria-label="Play the sound" disabled={disabled || !sounds.includes(value)} onClick={() => play(value)} className="w-8 shrink-0 px-0!"><PlayIcon /></Button>
    </>
  );
}

/** Saved when it is left or Enter is pressed; a number outside the limits is refused and put back. */
function NumberInput({ row, value, disabled, onChange }: { row: OptionRow; value: number; disabled: boolean; onChange(v: number): void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    if (text === String(value)) return;
    const read = readNumber(row, text);
    if ("value" in read) onChange(read.value);
    else {
      notify(read.error, "warning", 4);
      setText(String(value));
    }
  };
  return (
    <>
      <input type="number" aria-label={row.label} min={row.min ?? undefined} max={row.max ?? undefined} step={1} value={text}
        disabled={disabled} onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()} className={`${inputClass} w-24 text-right`} />
      {row.unit && <span className="text-body text-muted">{row.unit}</span>}
    </>
  );
}
