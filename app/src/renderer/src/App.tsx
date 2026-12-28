import { watchInstalledAgents } from "./agents/installed";
import { useEffect } from "react";
import type { AppCommand } from "@shared/commands";
import { ActivityBar } from "./components/ActivityBar";
import { ConfirmDialog } from "./dialogs/ConfirmDialog";
import { SettingsDialog } from "./settings/SettingsDialog";
import { WindowCorner } from "./components/SidebarToggle";
import { SideHeader } from "./panes/SideViews";
import { closeTab, TabStrip } from "./components/TabStrip";
import { Toasts } from "./components/Toasts";
import { useDashboardKeys } from "./dashboard/useDashboardKeys";
import { showNoticeTarget } from "./dashboard/showSession";
import { Palette } from "./palette/Palette";
import { BranchPicker } from "./git/BranchPicker";
import { openSettings } from "./settings/openSettings";
import { Sidebar } from "./sidebar/Sidebar";
import { StatusBar } from "./status/StatusBar";
import { useLayout } from "./store/layout";
import { usePalette } from "./store/palette";
import { focusedTab, useTabs } from "./store/tabs";
import { PaneRow } from "./panes/PaneRow";
import { Panes } from "./panes/Panes";
import { terminals } from "./terminal/sessions";
import { checkForUpdate, watchUpdates } from "./updates/updates";
import { VoiceLayer } from "./voice/VoiceLayer";

function runCommand(command: AppCommand): void {
  const tabs = useTabs.getState();
  if (command === "open-palette") usePalette.getState().show();
  else if (command === "show-dashboard") tabs.showOverview();
  else if (command === "new-terminal") terminals.open();
  else if (command === "close-terminal") {
    const shown = focusedTab(tabs);
    if (shown) void closeTab(shown);
  } else if (command === "next-terminal") tabs.selectNext(1);
  else if (command === "previous-terminal") tabs.selectNext(-1);
  else if (command === "open-settings") openSettings();
  else if (command === "check-updates") void checkForUpdate();
  else if (command === "toggle-sidebar") useLayout.getState().toggleSidebar();
  else if (command === "toggle-side-panel") tabs.toggleSide();
  else if (command.startsWith("select-tab-")) tabs.selectAt(Number(command.slice("select-tab-".length)));
}

/** The window: the top line (window buttons and tabs), the activity bar and the sidebar on the left, the tab shown in
 *  the middle, the status bar. */
export function App() {
  const sidebar = useLayout((s) => s.sidebar);

  useEffect(() => window.terminall.commands.onCommand(runCommand), []);
  useEffect(watchInstalledAgents, []);
  useEffect(watchUpdates, []);
  useDashboardKeys();
  useEffect(() => window.terminall.notifications.onShowSession(showNoticeTarget), []);

  return (
    <div className="flex h-full flex-col bg-bg text-text">
      {/* the top line (the window buttons, the app's name and the sidebar button, the tabs, then the side panel's
          icons above it; its empty space moves the window), then the activity bar, the sidebar, the middle and the
          side panel */}
      <PaneRow left={<ActivityBar />} top={
        <header data-window-bar className="drag flex h-10 shrink-0 items-stretch border-b border-border bg-bar">
          <WindowCorner />
          <TabStrip />
          <SideHeader />
        </header>}>
        {sidebar && <Sidebar />}
        <div className="flex min-w-0 flex-1 flex-col">
          <Panes empty={<Empty />} />
        </div>
      </PaneRow>
      <StatusBar />
      <Palette />
      <BranchPicker />
      <VoiceLayer />
      <Toasts />
      <SettingsDialog />
      <ConfirmDialog />
    </div>
  );
}

function Empty() {
  return (
    <div className="grid h-full place-items-center">
      <div className="text-center text-sm text-muted">
        <p>Open a session from a workspace in the sidebar, or a new terminal.</p>
        <p className="mt-2 text-body text-faint">⌘T new terminal · ⌘K search · ⌘0 overview · ⌘B sidebar</p>
      </div>
    </div>
  );
}
