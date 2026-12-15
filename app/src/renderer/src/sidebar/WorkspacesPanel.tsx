import { useMemo } from "react";
import { AddFolderIcon, FolderIcon } from "../components/icons";
import { useDashboard } from "../store/dashboard";
import { terminalTabs, useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import { useChats } from "../store/chats";
import { chatTitle } from "../chat/chatTitle";
import { sidebarGroups } from "./groups";
import { PanelAction, PanelHeader } from "./PanelHeader";
import { WorkspaceGroup } from "./WorkspaceGroup";
import { useSharedGitRepos } from "../git/sharedRepos";
import { terminals } from "../terminal/sessions";

const GIT_EVERY_MS = 30_000;

/** The workspaces, each with the sessions in its folders, then Other: the sessions and terminals in none. */
export function WorkspacesPanel() {
  const workspaces = useWorkspaces((s) => s.workspaces);
  const loaded = useWorkspaces((s) => s.loaded);
  const rows = useDashboard((s) => s.state?.sessions);
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const chats = useChats((s) => s.chats);
  const add = () => void useWorkspaces.getState().add();
  const repos = useSharedGitRepos(GIT_EVERY_MS);

  const groups = useMemo(() => {
    const terms = terminalTabs(tabs).map((t) => ({ id: t.id, name: t.title || t.name, workspace: t.workspace, cwd: terminals.get(t.id)?.cwd }));
    const chatRows = Object.values(chats).map((c) => ({ id: c.id, name: chatTitle(c), workspace: c.workspace, status: c.status, agent: c.agent, cwd: c.cwd }));
    return sidebarGroups(workspaces, rows ?? [], terms, chatRows);
  }, [workspaces, rows, tabs, chats]);

  return (
    <>
      <PanelHeader title="Workspaces">
        <PanelAction label="Add a workspace: choose its folder" onClick={add}><AddFolderIcon className="size-[18px]" /></PanelAction>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {loaded && !workspaces.length && (
          <button type="button" onClick={add}
            className="mx-1.5 my-1 flex w-[calc(100%-12px)] cursor-pointer items-center gap-2 rounded-md border border-dashed border-border-focus px-3 py-2.5 text-left text-body text-muted hover:border-accent hover:text-bright">
            <FolderIcon className="size-4 shrink-0" />
            Add a workspace: choose a folder you work in. The sessions you open from it show under it.
          </button>
        )}
        {groups.map((g) => <WorkspaceGroup key={g.workspace?.id ?? "other"} group={g} activeTab={activeId} repos={repos} />)}
      </div>
    </>
  );
}

