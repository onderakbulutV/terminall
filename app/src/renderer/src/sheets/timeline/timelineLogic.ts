// The timeline view's rules, without the DOM: its filters, its search words, the line under its title, and which
// entry is highlighted as the list changes.
import type { EntryView, Timeline } from "@shared/timeline";

/** How often an open timeline asks again, and how long typing waits before it searches. */
export const RELOAD_MS = 3000;
export const SEARCH_DELAY_MS = 120;

export const KIND_ICON: Record<string, string> = { prompt: "✉", reply: "◆", tool: "⌘", error: "✗", terminal: "⌨", status: "●", sent: "↵" };

/** The filter buttons: a label and the search word it adds or removes. */
export const KIND_FILTERS: [string, string][] = [["Errors", "is:error"], ["Prompts", "is:prompt"], ["Replies", "is:reply"],
  ["Tools", "is:tool"], ["Terminals", "is:terminal"], ["Failed commands", "is:failed-command"]];

export const SEARCH_PLACEHOLDER =
  "Search prompts, replies, commands, folders and errors   is:error · is:prompt · is:tool · is:failed-command";

const words = (query: string) => query.split(/\s+/).filter(Boolean);

/** Is this filter word in the search? */
export const hasToken = (query: string, token: string) => words(query).includes(token);

/** The search with the filter word added, or removed when it was there. */
export function toggleToken(query: string, token: string): string {
  const all = words(query);
  return (all.includes(token) ? all.filter((w) => w !== token) : [...all, token]).join(" ");
}

/** "12 of 40 entries · last 24 h · newest 300 shown · ↑/↓ · Enter: details · …" */
export function timelineSub(t: Timeline): string {
  const shown = t.entries.length;
  return `${t.matched} of ${t.total} entries · last ${t.hours} h` + (shown < t.matched ? ` · newest ${shown} shown` : "") +
    " · ↑/↓ · Enter: details · Tab: this row / all · Esc: close";
}

/** What an empty list says. */
export const emptyText = (t: Timeline) => (t.total ? "Nothing matches the search" : "Nothing recorded in the history window");

/** The highlighted index moved by `step`, within the list. */
export function moveActive(index: number, step: number, count: number): number {
  return count ? Math.max(0, Math.min(count - 1, index + step)) : 0;
}

/** After a reload the same entry stays highlighted; when it is gone, the same place does. */
export function keepActive(entries: EntryView[], activeId: string | null, index: number): number {
  const found = activeId ? entries.findIndex((e) => e.id === activeId) : -1;
  return found >= 0 ? found : Math.max(0, Math.min(index, entries.length - 1));
}

/** The facts an open entry lists; its tool, status and folder only when it has them. */
export function entryFacts(x: EntryView): [string, string][] {
  const facts: [string, string][] = [["When", x.stamp], ["Provider", x.provider], ["Session", x.session], ["Project", x.project],
    ["Folder", x.folder], ["Kind", x.kind], ["Tool", x.tool], ["Status", x.status]];
  return facts.filter(([k, v]) => v || !(k === "Tool" || k === "Status" || k === "Folder"));
}

/** The label above an open entry's output. */
export function outputLabel(x: EntryView): string {
  if (x.output) return x.kind === "error" ? "Error output (the end of it)" : "Output";
  return x.kind === "error" ? "The tool reported a failure without any output." : "";
}
