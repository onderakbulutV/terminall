// The palette's actions for the timeline, git changes and answer views (the Python window's labels and keys).
import { openAnswer, openChanges, openTimeline, toggleFiles } from "../sheets/openViews";
import type { PaletteItem } from "./items";

export function viewItems(): PaletteItem[] {
  return [
    { kind: "Action", label: "Timeline of the selected row", sub: "prompts, replies, tool activity and errors", shortcut: "l",
      run: () => openTimeline() },
    { kind: "Action", label: "Timeline of every session", sub: "search the whole history window", run: () => openTimeline(true) },
    { kind: "Action", label: "Failed tools in the timeline", sub: "every session's recorded tool failures",
      run: () => openTimeline(true, "is:error") },
    { kind: "Action", label: "Answer the selected session's question", sub: "Claude Code and Codex questions", shortcut: "q",
      run: () => void openAnswer() },
    { kind: "Action", label: "Git changes", sub: "uncommitted changes and edited files", shortcut: "d", run: () => openChanges() },
    { kind: "Action", label: "Recently edited files: all / selected", sub: "", shortcut: "t", run: () => toggleFiles() },
  ];
}
