import { useEffect } from "react";
import type { AppCommand } from "@shared/commands";
import { TabBar } from "./components/TabBar";
import { TerminalView } from "./components/TerminalView";
import { Toasts } from "./components/Toasts";
import { DashboardView } from "./dashboard/DashboardView";
import { useDashboardKeys } from "./dashboard/useDashboardKeys";
import { showNoticeTarget } from "./dashboard/showSession";
import { Palette } from "./palette/Palette";
import { openSettings } from "./settings/openSettings";
import { Sheet } from "./sheets/Sheet";
import { usePalette } from "./store/palette";
import { useTabs } from "./store/tabs";
import { terminals } from "./terminal/sessions";
import { VoiceLayer } from "./voice/VoiceLayer";

function runCommand(command: AppCommand): void {
  const { activeId, dashboard, selectNext, showDashboard } = useTabs.getState();
  if (command === "open-palette") usePalette.getState().show();
  else if (command === "show-dashboard") showDashboard();
  else if (command === "new-terminal") terminals.open();
  else if (command === "close-terminal" && activeId && !dashboard) terminals.close(activeId);
  else if (command === "next-terminal") selectNext(1);
  else if (command === "previous-terminal") selectNext(-1);
  else if (command === "open-settings") openSettings();
}

export function App() {
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const dashboard = useTabs((s) => s.dashboard);

  useEffect(() => window.terminall.commands.onCommand(runCommand), []);
  useDashboardKeys();
  useEffect(() => window.terminall.notifications.onShowSession(showNoticeTarget), []);

  return (
    <div className="flex h-full flex-col bg-bg text-text">
      <TabBar />
      <main className="relative min-h-0 flex-1">
        {/* every terminal keeps its view (and scrollback) while another tab is shown */}
        {tabs.map((tab) => (
          <TerminalView key={tab.id} id={tab.id} active={!dashboard && tab.id === activeId} />
        ))}
        {dashboard && <DashboardView />}
        {dashboard && <Sheet />}
      </main>
      <Palette />
      <VoiceLayer />
      <Toasts />
    </div>
  );
}
