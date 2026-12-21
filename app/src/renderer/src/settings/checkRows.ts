// Settings › Supervisor's checks before done, without the page: one row for each open project and for each project
// whose check is kept while it isn't open, and the settings after one row changes.

export interface CheckRow {
  root: string;
  name: string;
  command: string;
  open: boolean;
}

export const MAX_CHECK = 400;

/** The open projects first, in their order, then the closed ones with a check, by name. */
export function checkRows(open: readonly { root: string; name: string }[], saved: Readonly<Record<string, string>>): CheckRow[] {
  const rows = open.map((p) => ({ root: p.root, name: p.name, command: saved[p.root] ?? "", open: true }));
  const shown = new Set(open.map((p) => p.root));
  const closed = Object.entries(saved).filter(([root]) => !shown.has(root))
    .map(([root, command]) => ({ root, name: root.split("/").filter(Boolean).at(-1) ?? root, command, open: false }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...rows, ...closed];
}

/** The checks with one project's command set; an empty one removes it. */
export function withCheck(saved: Readonly<Record<string, string>>, root: string, command: string): Record<string, string> {
  const next = { ...saved };
  const line = command.replace(/\s+/g, " ").trim();
  if (line) next[root] = line.slice(0, MAX_CHECK);
  else delete next[root];
  return next;
}
