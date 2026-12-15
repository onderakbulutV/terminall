import { FilesPanel } from "../files/FilesPanel";
import { ResizeHandle } from "../components/ResizeHandle";
import { useShownWidths } from "../panes/PaneRow";
import { dragBounds, SIDEBAR } from "../panes/widths";
import { useLayout } from "../store/layout";
import { AgentsPanel } from "./AgentsPanel";
import { ChatPanel } from "./ChatPanel";
import { OverviewPanel } from "./OverviewPanel";
import { WorkspacesPanel } from "./WorkspacesPanel";

/** The sidebar: the panel chosen in the activity bar, and the line on its right that changes its width. */
export function Sidebar() {
  const activity = useLayout((s) => s.activity);
  const shown = useShownWidths();
  return (
    <>
      <aside aria-label="Sidebar" style={{ width: shown.sidebar }} className="flex h-full shrink-0 flex-col bg-bar">
        {activity === "overview" ? <OverviewPanel /> : activity === "chat" ? <ChatPanel />
          : activity === "agents" ? <AgentsPanel /> : activity === "files" ? <FilesPanel /> : <WorkspacesPanel />}
      </aside>
      <ResizeHandle label="Drag to resize the sidebar" width={shown.sidebar} bounds={dragBounds("sidebar", shown.room, shown)}
        initial={SIDEBAR.initial} grows="ArrowRight" onWidth={(width) => useLayout.getState().setSidebarWidth(width)} />
    </>
  );
}
