import type { ReactNode } from "react";
import { openSettings } from "../settings/openSettings";
import { useDashboard } from "../store/dashboard";
import { useLayout, type Activity } from "../store/layout";
import { openLibrary } from "../sheets/openWorkViews";
import { BookIcon, FolderIcon, GearIcon, NoteIcon, OverviewIcon, RobotIcon } from "./icons";

/** The strip along the left edge: what the sidebar shows (workspaces, the overview, Agents, Notes;
 *  choosing the one shown hides the sidebar), the Library (a tab in
 *  the middle), and Settings alone at the bottom. */
export function ActivityBar() {
  const activity = useLayout((s) => s.activity);
  const sidebar = useLayout((s) => s.sidebar);
  const show = useLayout((s) => s.showActivity);
  const attention = useDashboard((s) => s.state?.attention ?? 0);
  const agentsWaiting = useDashboard((s) => s.state?.agent?.waiting ?? 0);
  const notes = useDashboard((s) => s.state?.agent?.notes ?? 0);

  const item = (id: Activity, label: string, icon: ReactNode, badge = 0, look = "bg-warn") => {
    const on = sidebar && activity === id;
    return (
      <button key={id} type="button" onClick={() => show(id)} aria-pressed={on} aria-label={label} title={label}
        className={`relative grid h-11 w-full cursor-pointer place-items-center border-l-2 ${
          on ? "border-accent text-bright" : "border-transparent text-muted hover:text-bright"}`}>
        {icon}
        {badge > 0 && (
          <span className={`absolute top-0.5 right-0.5 grid h-5 min-w-5 place-items-center rounded-full ${look} px-1 text-body leading-none font-semibold tabular-nums text-bg`}>
            {badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <nav aria-label="Views" className="flex w-12 shrink-0 flex-col border-r border-border bg-bar">
      {item("workspaces", "Workspaces", <FolderIcon className="size-5" />)}
      {item("overview", "Overview", <OverviewIcon className="size-5" />, attention)}
      {item("agents", agentsWaiting ? `Agents (${agentsWaiting} waiting for you)` : "Agents", <RobotIcon className="size-5" />, agentsWaiting)}
      {item("notes", notes ? `Notes (Ally suggests ${notes})` : "Notes", <NoteIcon className="size-5" />, notes, "bg-accent")}
      <button type="button" onClick={() => openLibrary()} aria-label="Library" title="Library: saved prompts and commands (opens as a tab)"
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
