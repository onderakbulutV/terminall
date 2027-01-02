// Notes, without the page: the lines its list and its banners show.
import { NOTE_SECTIONS, NOTES_READ, type NoteSuggestion, type ProjectNotesRow } from "@shared/projectNotes";

export const notesSession = (root: string): string => `notes:${root}`;

/** The tip over a project in the list. */
export function rowTip(r: ProjectNotesRow): string {
  const waiting = r.suggestions.length;
  return [r.label, waiting ? `Ally suggests ${counted(waiting)}` : r.kept ? "Has notes" : "Nothing noted yet"].join("\n");
}

export const counted = (n: number): string => (n === 1 ? "1 note" : `${n} notes`);

/** Where a suggestion would go and what it comes from. */
export const suggestionFrom = (s: NoteSuggestion): string => `${NOTE_SECTIONS[s.section]} · from “${s.agentName}”`;

/** Said under the title while the notes are longer than what Ally reads ("" otherwise). */
export function lengthLine(text: string): string {
  const over = [...text.trim()].length > NOTES_READ;
  return over ? `Ally reads the first ${NOTES_READ.toLocaleString("en-US")} characters. Shorten the notes so it reads all of them.` : "";
}

/** An agent's suggestions, and the project they are about first. */
export function notesFrom(rows: readonly ProjectNotesRow[], agent: string): { root: string; name: string; count: number } | null {
  const mine = rows.filter((r) => r.suggestions.some((s) => s.agent === agent));
  if (!mine.length) return null;
  return { root: mine[0].root, name: mine[0].name, count: mine.reduce((n, r) => n + r.suggestions.filter((s) => s.agent === agent).length, 0) };
}
