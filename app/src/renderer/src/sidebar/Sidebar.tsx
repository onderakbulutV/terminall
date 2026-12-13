import { useLayout } from "../store/layout";
import { AgentsPanel } from "./AgentsPanel";
import { ChatPanel } from "./ChatPanel";
import { OverviewPanel } from "./OverviewPanel";
import { WorkspacesPanel } from "./WorkspacesPanel";

/** The sidebar: the panel chosen in the activity bar. */
export function Sidebar() {
  const activity = useLayout((s) => s.activity);
  return (
    <aside aria-label="Sidebar" className="flex h-full w-72 shrink-0 flex-col border-r border-border bg-bar">
      {activity === "overview" ? <OverviewPanel /> : activity === "chat" ? <ChatPanel />
        : activity === "agents" ? <AgentsPanel /> : <WorkspacesPanel />}
    </aside>
  );
}
