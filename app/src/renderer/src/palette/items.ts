// What the command palette offers: the views and actions, the sessions and the terminal tabs. Each item says what
// it does when picked; the palette only finds and runs them.
import type { SessionRow } from "@shared/dashboard";
import { useDashboard } from "../store/dashboard";
import { useSheet } from "../store/sheet";
import { useTabs, type Tab } from "../store/tabs";
import { terminals } from "../terminal/sessions";

export interface PaletteItem {
  kind: "Action" | "Session" | "Terminal";
  label: string;
  sub: string;
  shortcut?: string;
  run(): void;
}

/** Shows a session: its tab when it runs in the app, else the dashboard with it selected. */
function showSession(row: SessionRow): void {
  const tabs = useTabs.getState();
  if (row.terminal && tabs.tabs.some((t) => t.id === row.terminal)) {
    tabs.select(row.terminal);
    return;
  }
  tabs.showDashboard();
  if (useDashboard.getState().options.feedFor !== row.sid) useDashboard.getState().focus(row.sid);
}

function actions(includeClosed: boolean): PaletteItem[] {
  return [
    { kind: "Action", label: "Dashboard", sub: "sessions, usage, details and the live feed", shortcut: "⌘0",
      run: () => useTabs.getState().showDashboard() },
    { kind: "Action", label: "New terminal", sub: "a shell in a new tab", shortcut: "⌘T", run: () => terminals.open() },
    { kind: "Action", label: "Replies of the selected session", sub: "the last messages", shortcut: "y",
      run: () => {
        const sid = useDashboard.getState().options.feedFor;
        useTabs.getState().showDashboard();
        if (sid) useSheet.getState().open("replies", { sid });
      } },
    { kind: "Action", label: includeClosed ? "Hide closed sessions" : "Show closed sessions", sub: "in the sessions table",
      run: () => useDashboard.getState().showClosed(!includeClosed) },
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
    ...actions(options.includeClosed),
    ...(state?.sessions ?? []).map(sessionItem),
    ...useTabs.getState().tabs.map(tabItem),
  ];
}
