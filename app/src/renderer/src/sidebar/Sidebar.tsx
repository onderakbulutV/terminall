import { useMemo } from "react";
import { BookIcon, ChatIcon, FolderIcon, GearIcon, OverviewIcon, PlusIcon } from "../components/icons";
import { openSettings } from "../settings/openSettings";
import { openAgent } from "../sheets/agent/openAgent";
import { openLibrary } from "../sheets/openWorkViews";
import { useDashboard } from "../store/dashboard";
import { activeTab, terminalTabs, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { sidebarGroups, type SidebarItem } from "./groups";
import { WorkspaceGroup } from "./WorkspaceGroup";

/** The left side: the workspaces with what is open in each, and the app's places at the bottom. */
export function Sidebar() {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const loaded = useWorkspaces((s) => s.loaded);
  const rows = useDashboard((s) => s.state?.sessions);
  const folders = useDashboard((s) => s.state?.terminalFolders);
  const tabs = useTabs((s) => s.tabs);
  const shown = useTabs((s) => activeTab(s));

  const groups = useMemo(() => {
    const cwd = new Map((folders ?? []).map((f) => [f.id, f.cwd]));
    const terms = terminalTabs(tabs).map((t) => ({ id: t.id, name: t.title || t.name, cwd: cwd.get(t.id) ?? "" }));
    return sidebarGroups(workspaces, rows ?? [], terms);
  }, [workspaces, rows, folders, tabs]);

  const isActive = (key: string) => {
    if (!shown) return false;
    const item = groups.flatMap((g) => g.items).find((i) => i.key === key) as SidebarItem | undefined;
    if (!item) return false;
    if (item.kind === "terminal") return shown.id === item.tabId;
    return shown.id === item.row.terminal || shown.sid === item.row.sid;
  };

  return (
    <nav aria-label="Workspaces" className="flex h-full w-64 shrink-0 flex-col border-r border-border bg-bar">
      <div className="flex shrink-0 items-center justify-between px-3 pt-2 pb-1">
        <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">Workspaces</span>
        <button type="button" aria-label="Add a workspace" title="Add a workspace (choose its folder)"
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
            Add a folder you work in as a workspace. Sessions in it show here.
          </button>
        )}
        {groups.map((g) => <WorkspaceGroup key={g.workspace?.id ?? "other"} group={g} isActive={isActive} />)}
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
