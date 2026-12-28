import { openAnswer, openChanges, openCompare, openReplies, openTimeline, toggleFeed, toggleFiles } from "../sheets/openViews";
import { useLayout } from "../store/layout";
import type { PaletteItem } from "./item";

const view = (label: string, sub: string, run: () => void, shortcut?: string): PaletteItem =>
  ({ id: `view:${label}`, group: "Actions", icon: "view", label, sub, run, shortcut });

/** The views of the selected session, and what the overview shows. */
export function viewItems(): PaletteItem[] {
  const { sessionsOpen, idleOpen, feedShown, flip } = useLayout.getState();
  return [
    view("Replies of the selected session", "the last messages", openReplies, "y"),
    view("Timeline of the selected session", "prompts, replies, tool activity and errors", () => openTimeline(), "l"),
    view("Timeline of every session", "search the whole history window", () => openTimeline(true)),
    view("Failed tools in the timeline", "every session's recorded tool failures", () => openTimeline(true, "is:error")),
    view("Answer the selected session's question", "Its permission requests and choices", () => void openAnswer(), "q"),
    view("Git changes of the selected session", "uncommitted changes and edited files", openChanges, "d"),
    view("Compare with another session", "replies and git changes side by side", openCompare, "c"),
    view("Recently edited files: all / selected", "in the overview", toggleFiles, "t"),
    view("Live feed: all / selected", "in the overview", toggleFeed, "f"),
    view(feedShown ? "Hide the live feed" : "Show the live feed", "in the overview", () => flip("feedShown")),
    view(idleOpen ? "Hide idle sessions" : "Show idle sessions", "in the overview", () => flip("idleOpen")),
    view(sessionsOpen ? "Fold the sessions table" : "Open the sessions table", "in the overview", () => flip("sessionsOpen")),
  ];
}
