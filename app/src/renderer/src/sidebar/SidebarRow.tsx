import { STATUS_TONE } from "../dashboard/present";
import { folderName } from "@shared/workspaces";
import { AddFolderIcon, OpenIcon, StatusIcon, TerminalIcon } from "../components/icons";
import { showSession } from "../dashboard/showSession";
import { AgentMark } from "../components/ProviderMark";
import { useDashboard } from "../store/dashboard";
import { useTabs } from "../store/tabs";
import { useWorkspaces } from "../store/workspaces";
import type { SidebarItem } from "./groups";

/** One session or terminal in a workspace; a click shows its tab in the middle of the window (a session running
 *  outside the app opens in a tab to read, marked with an arrow). In Other, such a session can make a workspace of
 *  its folder. */
export function SidebarRow({ item, active, canAddFolder = false }: { item: SidebarItem; active: boolean; canAddFolder?: boolean }) {
  const show = () => {
    if (item.kind === "elsewhere") return showSession(item.row);
    useTabs.getState().select(item.tabId);
    if (item.kind === "session") useDashboard.getState().select(item.row.sid);
  };
  const base = `flex w-full cursor-pointer items-center gap-2 rounded-md py-1 pr-2 pl-6 text-left text-[13px] ${
    active ? "bg-accent/15 text-bright" : "text-text hover:bg-row-hover"}`;
  if (item.kind === "terminal") {
    return (
      <button type="button" className={base} title={item.name} onClick={show}>
        <TerminalIcon className="size-3.5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
      </button>
    );
  }
  const { row } = item;
  const tone = STATUS_TONE[row.status];
  const where = item.kind === "elsewhere" ? "\nRuns outside terminALL: opens here to read" : "";
  const button = (
    <button type="button" className={base} title={`${row.doing || row.name}${where}`} onClick={show}>
      <AgentMark agent={row.agent} className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{row.name}</span>
        <span className={`block truncate text-[11px] ${row.stuck ? "text-warn" : "text-faint"}`}>{row.doing}</span>
      </span>
      {item.kind === "elsewhere" && <span title="Runs outside terminALL"><OpenIcon className="size-3 shrink-0 text-faint" /></span>}
      <span title={row.status} className={`shrink-0 ${tone.className}`}><StatusIcon status={row.status} /></span>
    </button>
  );
  if (!canAddFolder || item.kind !== "elsewhere" || !row.cwd) return button;
  const name = folderName(row.cwd);
  return (
    <div className="group/row relative">
      {button}
      <button type="button" onClick={() => void useWorkspaces.getState().addPath(row.cwd)}
        aria-label={`Add ${name} as a workspace`} title={`Add its folder, ${name}, as a workspace`}
        className="absolute top-1/2 right-1 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded bg-bar text-muted opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 hover:text-bright">
        <AddFolderIcon className="size-3.5" />
      </button>
    </div>
  );
}
