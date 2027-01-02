import { openSettings } from "../settings/openSettings";
import { SETTINGS_PAGES } from "../settings/pages";
import { showNotes } from "../notes/openNotes";
import { openAgents } from "../sheets/agent/openAgent";
import { openLibrary, openPresets, openWorktree } from "../sheets/openWorkViews";
import { useDashboard } from "../store/dashboard";
import { useTabs } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import { openWelcome } from "../welcome/welcome";
import type { PaletteIconName, PaletteItem } from "./item";

const go = (icon: PaletteIconName, label: string, sub: string, run: () => void, shortcut?: string): PaletteItem =>
  ({ id: `go:${label}`, group: "Actions", icon, label, sub, run, shortcut, section: "Go to" });
const typed = (icon: PaletteIconName, label: string, sub: string, run: () => void, shortcut?: string): PaletteItem =>
  ({ ...go(icon, label, sub, run, shortcut), section: undefined });

/** The window's places, and the actions that belong to none of them. */
export function goItems(): PaletteItem[] {
  const { includeClosed, feedFor } = useDashboard.getState().options;
  return [
    go("overview", "Overview", "every session, its details, edited files and commits", () => useTabs.getState().showOverview(), "⌘0"),
    go("branch", "Source Control", "changes, branches and pull requests", () => useTabs.getState().openGitPanel()),
    go("files", "Files", "browse the folders of your workspaces", () => useTabs.getState().showSideView("files")),
    go("agent", "Agents", "work on a goal one step at a time", openAgents, "g"),
    go("view", "Notes", "what agents should know about each project", showNotes),
    go("library", "Library", "saved prompts and commands", openLibrary, "s"),
    go("settings", "Settings", "", () => openSettings(), "⌘,"),
    typed("terminal", "New terminal", "a shell in a new tab", () => terminals.open(), "⌘T"),
    typed("chat", "Current session chat", "the session in the middle, followed as a chat", () => useTabs.getState().showSideView("session")),
    typed("view", "First steps", "welcome: connect an agent, choose a folder, ask for something", openWelcome),
    typed("library", "Project presets", "open a set of tabs in one go", openPresets, "p"),
    typed("branch", "Create worktree and open session", "a new branch and folder from the selected session's checkout", openWorktree),
    typed("view", includeClosed ? "Hide closed sessions" : "Show closed sessions", "in the overview",
      () => useDashboard.getState().showClosed(!includeClosed)),
    typed("settings", "Tags of the selected session", "choose its roles, such as release or developer",
      () => openSettings("tags", feedFor ?? undefined)),
  ];
}

export const settingsItems = (): PaletteItem[] => SETTINGS_PAGES.flatMap(([, pages]) => pages.map((p) => ({
  id: `settings:${p.id}`, group: "Settings", icon: "settings", label: p.title, sub: p.about, words: p.keywords, run: () => openSettings(p.id),
})));
