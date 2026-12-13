// The sessions table's columns by id (the settings file's ids, shared with the Python app), and which of them
// show: those not hidden in Settings › Columns, and Tags only while some session has a tag. Doing and Model
// are on each row's second line.
import type { SessionRow } from "@shared/dashboard";

export const SESSION_COLUMNS = [
  ["dot", ""], ["kind", "Type"], ["name", "Session"], ["tags", "Tags"], ["project", "Project"], ["status", "Status"],
  ["up", "Up"], ["spark", "Activity 30m"], ["c5", "5h $"], ["cost", "Total $"], ["out", "Out"], ["ctx", "Ctx"],
  ["last", "Last"], ["doing", "Doing"], ["model", "Model"],
] as const;

export type SessionColumn = (typeof SESSION_COLUMNS)[number][0];

/** What Settings › Columns calls a column. */
export const columnLabel = (label: string): string => label || "Status dot";

export function shownColumns(hidden: readonly string[], rows: readonly SessionRow[]): Set<SessionColumn> {
  const off = new Set(hidden);
  if (!rows.some((r) => r.tags.length)) off.add("tags");
  return new Set(SESSION_COLUMNS.map(([id]) => id).filter((id) => !off.has(id)));
}
