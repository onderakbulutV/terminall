import type { ReactNode } from "react";
import { openSettings } from "../settings/openSettings";
import { useDashboard } from "../store/dashboard";
import { useLayout, type Activity } from "../store/layout";
import { GIT_PANEL_TAB_ID, useTabs } from "../store/tabs";
import { openLibrary } from "../sheets/openWorkViews";
import { BookIcon, BranchIcon, ChatIcon, FilesIcon, FolderIcon, GearIcon, OverviewIcon, RobotIcon } from "./icons";

/** The strip along the left edge: what the sidebar shows (workspaces, the overview, General Agent Chat, Agents;
 *  choosing the one shown hides the sidebar), source control (in the side panel on the right), the Library (a tab in
 *  the middle), and Settings alone at the bottom. */
export function ActivityBar() {
  const activity = useLayout((s) => s.activity);
  const sidebar = useLayout((s) => s.sidebar);
  const show = useLayout((s) => s.showActivity);
  const attention = useDashboard((s) => s.state?.attention ?? 0);
  const cardsToApprove = useDashboard((s) => (s.state?.agent ? s.state.agent.ready + s.state.agent.asking : 0));
  const agentsWaiting = useDashboard((s) => s.state?.agent?.waiting ?? 0);
  const gitShown = useTabs((s) => s.sideOpen && s.sideId === GIT_PANEL_TAB_ID);

  const item = (id: Activity, label: string, icon: ReactNode, badge = 0) => {
    const on = sidebar && activity === id;
    return (
      <button key={id} type="button" onClick={() => show(id)} aria-pressed={on} aria-label={label} title={label}
        className={`relative grid h-11 w-full cursor-pointer place-items-center border-l-2 ${
          on ? "border-accent text-bright" : "border-transparent text-muted hover:text-bright"}`}>
        {icon}
        {badge > 0 && (
          <span className="absolute top-1.5 right-2 grid h-4 min-w-4 place-items-center rounded-full bg-warn px-1 text-[10px] font-semibold text-bg">
            {badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav aria-label="Views" className="flex w-12 shrink-0 flex-col border-r border-border bg-bar">
      {item("files", "Files", <FilesIcon className="size-5" />)}
      {item("workspaces", "Workspaces", <FolderIcon className="size-5" />)}
      {item("overview", "Overview", <OverviewIcon className="size-5" />, attention)}
      {item("chat", "General Agent Chat", <ChatIcon className="size-5" />, cardsToApprove)}
      {item("agents", agentsWaiting ? `Agents (${agentsWaiting} waiting for you)` : "Agents", <RobotIcon className="size-5" />, agentsWaiting)}
      <button type="button" onClick={() => (gitShown ? useTabs.getState().setSideOpen(false) : useTabs.getState().openGitPanel())}
        aria-pressed={gitShown} aria-label="Source Control" title="Source Control (in the side panel)"
        className={`grid h-11 w-full cursor-pointer place-items-center border-l-2 ${gitShown ? "border-accent text-bright" : "border-transparent text-muted hover:text-bright"}`}>
        <BranchIcon className="size-5" />
      </button>
      <button type="button" onClick={() => openLibrary()} aria-label="Library" title="Library: saved prompts and chains (opens as a tab)"
        className="grid h-11 w-full cursor-pointer place-items-center border-l-2 border-transparent text-muted hover:text-bright">
        <BookIcon className="size-5" />
      </button>
      <span className="flex-1" />
      <button type="button" onClick={() => openSettings()} aria-label="Settings" title="Settings (⌘,)"
        className="grid h-11 w-full cursor-pointer place-items-center text-muted hover:text-bright">
        <GearIcon className="size-5" />
      </button>
    </nav>
  );
}
