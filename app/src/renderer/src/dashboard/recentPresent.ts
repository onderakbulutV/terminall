// How the Recently edited files and Recent commits panels read on screen (DOM-free).

/** The colour of the editing tool's name: a new file green, an edit yellow, anything else muted. */
export function toolTone(tool: string): string {
  if (tool === "Write") return "text-ok2 font-semibold";
  if (tool === "Edit" || tool === "MultiEdit" || tool === "NotebookEdit") return "text-warn font-semibold";
  return "text-muted font-semibold";
}

/** An edit from the last two minutes stands out. */
export const freshEdit = (ts: number, now: number) => now - ts < 120;

/** A commit from the last half hour stands out. */
export const freshCommit = (ts: number, now: number) => now - ts < 1800;

export const FILES_SUB = "t: all/selected · d: git diff";
export const COMMITS_TITLE = "Recent commits  ✦ Claude  ↑ not pushed";
export const NO_COMMITS = "no commits in the last 7 days";
