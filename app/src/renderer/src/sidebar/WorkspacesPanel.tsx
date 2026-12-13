import { useMemo } from "react";
import { AddFolderIcon, FolderIcon, PlusIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import { useDashboard } from "../store/dashboard";
import { terminalTabs, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { folderName } from "@shared/workspaces";
import { sidebarGroups, type LooseFolder } from "./groups";
import { PanelAction, PanelHeader } from "./PanelHeader";
import { WorkspaceGroup } from "./WorkspaceGroup";

/** The workspaces, each with the sessions opened from it. */
export function WorkspacesPanel() {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const loaded = useWorkspaces((s) => s.loaded);
  const rows = useDashboard((s) => s.state?.sessions);
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const add = () => void useWorkspaces.getState().add();

  const { groups, loose } = useMemo(() => {
    const terms = terminalTabs(tabs).map((t) => ({ id: t.id, name: t.title || t.name, workspace: t.workspace }));
    return sidebarGroups(workspaces, rows ?? [], terms);
  }, [workspaces, rows, tabs]);

  return (
    <>
      <PanelHeader title="Workspaces">
        <PanelAction label="Add a workspace: choose its folder" onClick={add}><AddFolderIcon /></PanelAction>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {loaded && !workspaces.length && (
          <button type="button" onClick={add}
            className="mx-1.5 my-1 flex w-[calc(100%-12px)] cursor-pointer items-center gap-2 rounded-md border border-dashed border-border-focus px-3 py-2.5 text-left text-xs text-muted hover:border-accent hover:text-bright">
            <FolderIcon className="size-4 shrink-0" />
            Add a workspace: choose a folder you work in. The sessions you open from it show under it.
          </button>
        )}
        {groups.map((g) => <WorkspaceGroup key={g.workspace?.id ?? "other"} group={g} activeTab={activeId} />)}
        {loose.length > 0 && <LooseFolders loose={loose} />}
      </div>
    </>
  );
}

/** The folders where sessions are open that no workspace holds: one click makes a workspace of each. */
function LooseFolders({ loose }: { loose: LooseFolder[] }) {
  return (
    <section aria-label="Open in other folders" className="mt-3 border-t border-border pt-2">
      <p className="px-1.5 pb-1 text-[11px] font-semibold text-muted" title="Folders where Claude Code or Codex is open that no workspace holds">
        Open in other folders
      </p>
      {loose.map(({ folder, rows }) => (
        <div key={folder} className="group flex items-center gap-2 rounded-md py-1 pr-1 pl-1.5 text-[13px] hover:bg-row-hover"
          title={`${folder}\n${rows.map((r) => r.name).join("\n")}`}>
          <FolderIcon className="size-3.5 shrink-0 text-muted" />
          <span className="min-w-0 flex-1 truncate text-text">{folderName(folder)}</span>
          <span className="flex shrink-0 items-center gap-0.5">
            {rows.slice(0, 3).map((r) => <AgentMark key={r.sid} agent={r.agent} className="size-3" />)}
            {rows.length > 3 && <span className="text-[11px] text-faint">+{rows.length - 3}</span>}
          </span>
          <button type="button" onClick={() => void useWorkspaces.getState().addPath(folder)}
            aria-label={`Add ${folderName(folder)} as a workspace`} title="Add as a workspace"
            className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-bg hover:text-bright">
            <PlusIcon className="size-3.5" />
          </button>
        </div>
      ))}
    </section>
  );
}
