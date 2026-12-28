// Project presets as the window sees them: the saved presets, what opening one would do item by item, and the
import type { StartKind } from "./agents";
import { problemText } from "./problems";
// result of opening it. The main process plans (it reads the disk and what is open); the window, which owns
// the tabs, opens what the plan says to open.

export type PresetKind = StartKind;

export interface PresetItemView {
  folder: string;
  kind: PresetKind;
  kindLabel: string;
  title: string;
}

export interface PresetView {
  id: string;
  name: string;
  /** A dashboard layout was saved with it (this window doesn't apply layouts yet). */
  layout: boolean;
  items: PresetItemView[];
}

/** What opening a preset would do with one item. */
export interface PlanRow extends PresetItemView {
  index: number;
  action: "reuse" | "open" | "skip";
  why: string;
  /** reuse: the key of the open session or terminal. */
  key?: string;
}

/** What opening it did with that item. */
export interface LaunchRow extends PlanRow {
  result: "opened" | "failed" | "reused" | "skipped";
  /** opened: the new terminal (its name for the user). */
  terminal?: string;
}

/** Opens a terminal for a row of the plan: ok and the new terminal's name, or why it failed. */
export type OpenRow = (row: PlanRow) => { ok: boolean; result: string };

/** Opens what the plan said to open, one item at a time; one failure doesn't stop the others. */
export function launchRows(rows: PlanRow[], open: OpenRow): LaunchRow[] {
  return rows.map((row): LaunchRow => {
    if (row.action === "reuse") return { ...row, result: "reused" };
    if (row.action === "skip") return { ...row, result: "skipped" };
    let outcome: { ok: boolean; result: string };
    try {
      outcome = open(row);
    } catch (e) {
      outcome = { ok: false, result: problemText(e) };
    }
    return outcome.ok
      ? { ...row, result: "opened", terminal: outcome.result, why: `Opened ${outcome.result}.` }
      : { ...row, result: "failed", why: `Couldn't open it: ${outcome.result}` };
  });
}

/** "Work: 2 opened, 1 reused, 1 failed": the notice after opening a preset, and whether it warns. */
export function launchSummary(name: string, rows: LaunchRow[]): { message: string; warn: boolean } {
  const count = (result: LaunchRow["result"]) => rows.filter((r) => r.result === result).length;
  const failed = count("failed");
  return { message: `${name}: ${count("opened")} opened, ${count("reused")} reused${failed ? `, ${failed} failed` : ""}`,
    warn: failed > 0 };
}

/** An app terminal tab, named as its tab shows it (presets save that name as the window's title). */
export interface TabLabel {
  id: string;
  label: string;
}

export interface PresetsView {
  presets: PresetView[];
  /** By preset id. */
  plans: Record<string, PlanRow[]>;
  /** False: changes last until the app quits. */
  saved: boolean;
}
