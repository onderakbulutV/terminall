// The palette's actions for the timeline, git changes and answer views (the Python window's labels and keys).
import { attentionLabel } from "../dashboard/attention";
import { openAnswer, openChanges, openCompare, openTimeline, toggleAttention, toggleFeed, toggleFiles } from "../sheets/openViews";
import type { PaletteItem } from "./items";

/** `attention`: the Needs attention filter is on. */
export function viewItems(attention: boolean): PaletteItem[] {
  return [
    { kind: "Action", label: attentionLabel(attention), sub: "waiting for an answer or possibly stuck", shortcut: "n",
      run: toggleAttention },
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
