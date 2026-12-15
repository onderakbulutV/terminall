// What the command palette offers: the views and actions, the sessions and the terminal tabs. Each item says what
// it does when picked; the palette only finds and runs them.
import type { SessionRow } from "@shared/dashboard";
import { showSession } from "../dashboard/showSession";
import { openSettings } from "../settings/openSettings";
import { openAgent } from "../sheets/agent/openAgent";
import { openLibrary, openPresets, openWorktree } from "../sheets/openWorkViews";
import { useDashboard } from "../store/dashboard";
import { useLayout } from "../store/layout";
import { useSheet } from "../store/sheet";
import { useTabs, type Tab } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import { viewItems } from "./viewItems";

export interface PaletteItem {
  kind: "Action" | "Session" | "Terminal";
  label: string;
  sub: string;
  shortcut?: string;
  run(): void;
}

function actions(includeClosed: boolean, sessionsOpen: boolean): PaletteItem[] {
  return [
    { kind: "Action", label: "Overview", sub: "sessions, details, edited files, the live feed and commits", shortcut: "⌘0",
      run: () => useTabs.getState().showOverview() },
    { kind: "Action", label: "New terminal", sub: "a shell in a new tab", shortcut: "⌘T", run: () => terminals.open() },
    { kind: "Action", label: "Replies of the selected session", sub: "the last messages", shortcut: "y",
      run: () => {
        const sid = useDashboard.getState().options.feedFor;
        if (sid) useSheet.getState().open("replies", { sid });
      } },
    ...viewItems(sessionsOpen),
    { kind: "Action", label: "Library of prompts and commands", sub: "fill in, preview, then send with the usual two Enters",
      shortcut: "s", run: openLibrary },
    { kind: "Action", label: "Project presets", sub: "open a set of windows in one go", shortcut: "p", run: openPresets },
    { kind: "Action", label: "General Agent Chat", sub: "one request → a reviewed prompt per project, sent to its session",
      shortcut: "g", run: () => openAgent() },
    { kind: "Action", label: "Agents", sub: "agents that work on a goal one step at a time", run: () => openAgent("agents") },
    { kind: "Action", label: "Create worktree and open session",
      sub: "a new branch and folder from the selected row's checkout, with a terminal, Claude Code or Codex in it", run: openWorktree },
    { kind: "Action", label: includeClosed ? "Hide closed sessions" : "Show closed sessions", sub: "in the sessions table",
      run: () => useDashboard.getState().showClosed(!includeClosed) },
    { kind: "Action", label: "Tags of the selected session", sub: "choose its roles, such as release or developer — in Settings",
      run: () => openSettings("tags", useDashboard.getState().options.feedFor ?? undefined) },
    { kind: "Action", label: "Manage tags", sub: "create, rename and delete tags — in Settings", run: () => openSettings("tags") },
    { kind: "Action", label: "Settings", sub: "appearance, columns, tags, notifications, alerts, voice", shortcut: "⌘,",
      run: () => openSettings() },
    { kind: "Action", label: "Keyboard shortcuts", sub: "every key, by where it works — in Settings", run: () => openSettings("shortcuts") },
  ];
}

function sessionItem(row: SessionRow): PaletteItem {
  return {
    kind: "Session",
    label: row.name,
    sub: [row.agent === "codex" ? "Codex" : "Claude", row.project, row.status, row.doing].filter(Boolean).join(" · "),
    run: () => showSession(row),
  };
}

function tabItem(tab: Tab): PaletteItem {
  return { kind: "Terminal", label: tab.title || tab.name, sub: "terminal tab", run: () => useTabs.getState().select(tab.id) };
}

/** Everything the palette can find right now. */
export function paletteItems(): PaletteItem[] {
  const { state, options } = useDashboard.getState();
  return [
    ...actions(options.includeClosed, useLayout.getState().sessionsOpen),
    ...(state?.sessions ?? []).map(sessionItem),
    ...useTabs.getState().tabs.map(tabItem),
  ];
}
