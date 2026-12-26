// The sessions table's columns by id (the settings file's ids, shared with the Python app), and which of them
// show: those not hidden in Settings › Columns, Tags only while some session has a tag, and no more than fit the
// table's width. Doing and Model are on each row's second line.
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

/** Columns the overview's View menu shows and hides together. */
const GROUPS = { cost: ["c5", "cost"], tokens: ["out"] } as const satisfies Record<string, readonly SessionColumn[]>;
export type ColumnGroup = keyof typeof GROUPS;

export const groupShown = (hidden: readonly string[], group: ColumnGroup): boolean => GROUPS[group].some((id) => !hidden.includes(id));

/** The hidden columns once `group` is shown or hidden. */
export function withGroup(hidden: readonly string[], group: ColumnGroup, shown: boolean): string[] {
  const rest = hidden.filter((id) => !(GROUPS[group] as readonly string[]).includes(id));
  return shown ? rest : [...rest, ...GROUPS[group]];
}

/** About how wide each column of the first line is, in rem (its padding included). */
const WIDTH: Partial<Record<SessionColumn, number>> = {
  dot: 2.4, kind: 4.2, name: 10.7, tags: 7, project: 6.4, status: 6.9, up: 4.3, spark: 6.3, c5: 3.7, cost: 3.9, out: 3.7, ctx: 2.6,
  last: 3.7,
};

/** What a narrow table leaves out, first to last. The status dot, the session and its status always stay. */
const LEFT_OUT: readonly SessionColumn[] = ["last", "up", "out", "c5", "spark", "cost", "ctx", "tags", "project", "kind"];

/** The first line's columns, in order, that fit a table `room` rem wide (0: not measured yet, so all of them). */
export function firstLineColumns(shown: ReadonlySet<SessionColumn>, room: number): (typeof SESSION_COLUMNS)[number][] {
  const columns = SESSION_COLUMNS.filter(([id]) => shown.has(id) && id in WIDTH);
  let over = room > 0 ? columns.reduce((sum, [id]) => sum + WIDTH[id]!, 0) - room : 0;
  const out = new Set<SessionColumn>();
  for (const id of LEFT_OUT) {
    if (over <= 0) break;
    if (!shown.has(id)) continue;
    out.add(id);
    over -= WIDTH[id]!;
  }
  return columns.filter(([id]) => !out.has(id));
}
