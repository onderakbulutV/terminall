import { useMemo } from "react";
import { BookIcon, ChatIcon, FolderIcon, GearIcon, OverviewIcon, PlusIcon } from "../components/icons";
import { SidebarToggle, WINDOW_BUTTONS } from "../components/SidebarToggle";
import { openSettings } from "../settings/openSettings";
import { openAgent } from "../sheets/agent/openAgent";
import { openLibrary } from "../sheets/openWorkViews";
import { useDashboard } from "../store/dashboard";
import { terminalTabs, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { sidebarGroups } from "./groups";
import { WorkspaceGroup } from "./WorkspaceGroup";

/** The left side: the workspaces with what is open in each, and the app's places at the bottom. */
export function Sidebar() {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const loaded = useWorkspaces((s) => s.loaded);
  const rows = useDashboard((s) => s.state?.sessions);
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);

  const groups = useMemo(() => {
    const terms = terminalTabs(tabs).map((t) => ({ id: t.id, name: t.title || t.name, workspace: t.workspace }));
    return sidebarGroups(workspaces, rows ?? [], terms);
  }, [workspaces, rows, tabs]);

  return (
    <nav aria-label="Workspaces" className="flex h-full w-64 shrink-0 flex-col border-r border-border bg-bar">
      {/* the window's top line: its buttons, then the sidebar's own; dragging it moves the window */}
      <div data-window-bar className={`drag flex h-10 shrink-0 items-center ${WINDOW_BUTTONS}`}>
        <SidebarToggle />
      </div>
      <div className="flex shrink-0 items-center justify-between px-3 pt-1 pb-1">
        <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">Workspaces</span>
        <button type="button" aria-label="Create a workspace" title="Create a workspace (choose its folder)"
          onClick={() => void useWorkspaces.getState().add()}
          className="grid size-6 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright">
          <PlusIcon />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {loaded && !workspaces.length && (
          <button type="button" onClick={() => void useWorkspaces.getState().add()}
            className="mx-1.5 my-2 flex w-[calc(100%-12px)] cursor-pointer items-center gap-2 rounded-md border border-dashed border-border-focus px-3 py-2.5 text-left text-xs text-muted hover:border-accent hover:text-bright">
            <FolderIcon className="size-4 shrink-0" />
            Create a workspace: choose a folder you work in. The sessions you open from it show under it.
          </button>
        )}
        {groups.map((g) => <WorkspaceGroup key={g.workspace?.id ?? "other"} group={g} activeTab={activeId} />)}
      </div>
      <div className="flex shrink-0 items-center gap-1 border-t border-border px-2 py-1.5">
        <Place label="Overview (⌘0)" onClick={() => useTabs.getState().showOverview()}><OverviewIcon className="size-4" /></Place>
        <Place label="General Agent Chat (g)" onClick={() => openAgent()}><ChatIcon className="size-4" /></Place>
        <Place label="Library (s)" onClick={openLibrary}><BookIcon className="size-4" /></Place>
        <span className="flex-1" />
        <Place label="Settings (⌘,)" onClick={() => openSettings()}><GearIcon className="size-4" /></Place>
      </div>
    </nav>
  );
}

function Place({ label, onClick, children }: { label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className="grid size-7 cursor-pointer place-items-center rounded-md text-muted hover:bg-row-hover hover:text-bright">
      {children}
    </button>
  );
}
