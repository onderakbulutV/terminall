// The palette's actions for the timeline, git changes and answer views (the Python window's labels and keys).
import { openAnswer, openChanges, openCompare, openTimeline, toggleFeed, toggleFiles } from "../sheets/openViews";
import { useLayout } from "../store/layout";
import type { PaletteItem } from "./items";

/** `sessionsOpen`: the overview's sessions table is open. */
export function viewItems(sessionsOpen: boolean): PaletteItem[] {
  return [
    { kind: "Action", label: sessionsOpen ? "Fold the sessions table" : "Open the sessions table",
      sub: "in the overview: folded, the panels below it get the room", run: () => useLayout.getState().toggleSessions() },
    { kind: "Action", label: "Timeline of the selected row", sub: "prompts, replies, tool activity and errors", shortcut: "l",
      run: () => openTimeline() },
    { kind: "Action", label: "Timeline of every session", sub: "search the whole history window", run: () => openTimeline(true) },
    { kind: "Action", label: "Failed tools in the timeline", sub: "every session's recorded tool failures",
      run: () => openTimeline(true, "is:error") },
    { kind: "Action", label: "Answer the selected session's question", sub: "Claude Code and Codex questions", shortcut: "q",
      run: () => void openAnswer() },
    { kind: "Action", label: "Git changes", sub: "uncommitted changes and edited files", shortcut: "d", run: () => openChanges() },
    { kind: "Action", label: "Compare with another session", sub: "replies and git changes side by side", shortcut: "c",
      run: openCompare },
    { kind: "Action", label: "Recently edited files: all / selected", sub: "", shortcut: "t", run: () => toggleFiles() },
    { kind: "Action", label: "Live feed: all / selected", sub: "", shortcut: "f", run: () => toggleFeed() },
  ];
}
