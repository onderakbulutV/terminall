import { useEffect } from "react";
import type { AppCommand } from "@shared/commands";
import { closeTab, TabStrip } from "./components/TabStrip";
import { TerminalView } from "./components/TerminalView";
import { TitleBar } from "./components/TitleBar";
import { Toasts } from "./components/Toasts";
import { ViewTab } from "./components/ViewTab";
import { DashboardView } from "./dashboard/DashboardView";
import { useDashboardKeys } from "./dashboard/useDashboardKeys";
import { showNoticeTarget } from "./dashboard/showSession";
import { Palette } from "./palette/Palette";
import { SessionTab } from "./session/SessionTab";
import { openSettings } from "./settings/openSettings";
import { Sidebar } from "./sidebar/Sidebar";
import { StatusBar } from "./status/StatusBar";
import { useLayout } from "./store/layout";
import { usePalette } from "./store/palette";
import { activeTab, terminalTabs, useTabs } from "./store/tabs";
import { terminals } from "./terminal/sessions";
import { VoiceLayer } from "./voice/VoiceLayer";

function runCommand(command: AppCommand): void {
  const tabs = useTabs.getState();
  if (command === "open-palette") usePalette.getState().show();
  else if (command === "show-dashboard") tabs.showOverview();
  else if (command === "new-terminal") terminals.open();
  else if (command === "close-terminal") {
    const shown = activeTab(tabs);
    if (shown) closeTab(shown);
  } else if (command === "next-terminal") tabs.selectNext(1);
  else if (command === "previous-terminal") tabs.selectNext(-1);
  else if (command === "open-settings") openSettings();
  else if (command === "toggle-sidebar") useLayout.getState().toggleSidebar();
}

/** The window: the title strip, the sidebar of workspaces, the tabs in the middle, the status bar. */
export function App() {
  const tabs = useTabs((s) => s.tabs);
  const shown = useTabs((s) => activeTab(s));
  const sidebar = useLayout((s) => s.sidebar);

  useEffect(() => window.terminall.commands.onCommand(runCommand), []);
  useDashboardKeys();
  useEffect(() => window.terminall.notifications.onShowSession(showNoticeTarget), []);

  return (
    <div className="flex h-full flex-col bg-bg text-text">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        {sidebar && <Sidebar />}
        <div className="flex min-w-0 flex-1 flex-col">
          <TabStrip />
          <main className="relative min-h-0 flex-1">
            {/* every terminal keeps its view (and scrollback) while another tab is shown */}
            {terminalTabs(tabs).map((tab) => (
              <TerminalView key={tab.id} id={tab.id} active={shown?.id === tab.id} />
            ))}
            {shown?.kind === "overview" && <DashboardView />}
            {shown?.kind === "view" && <ViewTab key={shown.id} tab={shown} />}
            {shown?.kind === "session" && <SessionTab key={shown.id} tab={shown} />}
            {!shown && <Empty />}
          </main>
        </div>
      </div>
      <StatusBar />
      <Palette />
      <VoiceLayer />
      <Toasts />
    </div>
  );
}

function Empty() {
  return (
    <div className="grid h-full place-items-center">
      <div className="text-center text-sm text-muted">
        <p>Open a session from a workspace in the sidebar, or a new terminal.</p>
        <p className="mt-2 text-xs text-faint">⌘T new terminal · ⌘K search · ⌘0 overview · ⌘B sidebar</p>
      </div>
    </div>
  );
}
