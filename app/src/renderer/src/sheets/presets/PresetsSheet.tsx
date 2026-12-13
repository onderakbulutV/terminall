import { useEffect, useState } from "react";
import { launchSummary, type LaunchRow, type PresetsView } from "@shared/presets";
import { notify } from "../../store/toasts";
import { Actions, Button, INPUT, Label } from "../library/ui";
import type { SheetProps } from "../registry";
import { openPreset, tabLabels } from "./openPreset";
import { PlanTable } from "./PlanTable";

const api = () => window.terminall.library;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Project presets: the windows a piece of work needs, opened in one go. Open checks the plan again first. */
export function PresetsSheet(_props: SheetProps) {
  const [view, setView] = useState<PresetsView | null>(null);
  const [active, setActive] = useState(0);
  const [name, setName] = useState("");
  const [results, setResults] = useState<Record<string, LaunchRow[]>>({});
  const [opening, setOpening] = useState<string | null>(null);

  const reload = async () => {
    try {
      setView(await api().presets(tabLabels()));
    } catch (e) {
      notify(`Couldn't read what is open: ${reason(e)}`, "warning", 6);
    }
  };
  useEffect(() => void reload(), []);

  if (!view) return <p className="p-4 text-xs text-muted">Loading…</p>;
  const index = Math.min(active, Math.max(0, view.presets.length - 1));
  const preset = view.presets[index];

  const saveOpen = async () => {
    const r = await api().presetFromOpen(name, tabLabels()).catch((e: unknown) => ({ error: reason(e), id: undefined }));
    if (r.error) notify(r.error, "warning", 5);
    if (r.id) setName("");
    await reload();
  };

  const open = async (id: string) => {
    setOpening(id);
    const r = await openPreset(id).catch((e: unknown) => ({ error: `Couldn't open it: ${reason(e)}` }));
    setOpening(null);
    if ("error" in r) {
      notify(r.error, "warning", 5);
      return;
    }
    setResults((all) => ({ ...all, [id]: r.rows }));
    const said = launchSummary(r.name, r.rows);
    notify(said.message, said.warn ? "warning" : "information", 5);
  };

  const remove = async (id: string) => {
    const r = await api().presetDelete(id);
    if (r.error) notify(r.error, "warning", 5);
    await reload();
  };

  const shown = preset ? results[preset.id] : undefined;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {!view.saved && <p className="border-b border-border px-4 py-1.5 text-[11px] text-faint">Changes last until terminALL quits</p>}
      <div className="grid min-h-0 flex-1 grid-cols-[18rem_1fr]">
        <div className="flex min-h-0 flex-col gap-2 border-r border-border p-3">
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name for what is open now"
            aria-label="Name for what is open now" className={INPUT} />
          <div><Button onClick={() => void saveOpen()}>Save what is open as a preset</Button></div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {view.presets.map((p, i) => (
              <li key={p.id} onClick={() => setActive(i)}
                className={`cursor-pointer truncate rounded px-2 py-1 text-xs ${i === index ? "bg-accent/15 text-bright" : "text-text hover:bg-row-hover"}`}>
                {p.name}
              </li>
            ))}
            {!view.presets.length && <li className="px-2 py-1 text-xs text-muted">No presets yet</li>}
          </ul>
        </div>
        <div className="min-h-0 overflow-y-auto p-4">
          {preset && (
            <>
              <h3 className="text-sm font-medium text-bright">{preset.name}</h3>
              <Label>{shown ? "What happened"
                : "What opening it would do (checked again when you open it: a window that closed since is opened anew)"}</Label>
              <PlanTable rows={shown ?? view.plans[preset.id] ?? []} />
              {preset.layout && <p className="mt-2 text-[11px] text-muted">It has a dashboard layout saved with it, which this window doesn't use yet.</p>}
              <Actions>
                <Button primary disabled={opening === preset.id} onClick={() => void open(preset.id)}>Open</Button>
                <Button onClick={() => void remove(preset.id)}>Delete</Button>
              </Actions>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
