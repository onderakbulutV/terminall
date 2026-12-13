// Opening a preset: the main process plans it again now, then each item the plan says to open becomes one of the
// app's terminal tabs (opened behind the dashboard, so the results stay in view).
import { launchRows, type LaunchRow, type TabLabel } from "@shared/presets";
import { tabName } from "../../composer/terminalHands";
import { useTabs } from "../../store/tabs";
import { launchIn } from "../../terminal/launch";
import { terminals } from "../../terminal/sessions";

/** The app's terminal tabs, named as they show. */
export const tabLabels = (): TabLabel[] => useTabs.getState().tabs.map((t) => ({ id: t.id, label: t.title || t.name }));

export async function openPreset(id: string): Promise<{ name: string; rows: LaunchRow[] } | { error: string }> {
  const plan = await window.terminall.library.presetPlan(id, tabLabels());
  if ("error" in plan) return plan;
  const rows = launchRows(plan.rows, (row) =>
    ({ ok: true, result: tabName(terminals.open({ launch: launchIn(row.folder, row.kind), name: row.title || undefined, background: true })) }));
  return { name: plan.name, rows };
}
