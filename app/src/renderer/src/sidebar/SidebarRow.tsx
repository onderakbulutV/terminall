import { STATUS_TONE } from "../dashboard/present";
import { StatusIcon, TerminalIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import { useDashboard } from "../store/dashboard";
import { useTabs } from "../store/tabs";
import type { SidebarItem } from "./groups";

/** One session (or terminal) opened from a workspace; a click shows its tab in the middle of the window. */
export function SidebarRow({ item, active }: { item: SidebarItem; active: boolean }) {
  const show = () => {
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
  return (
    <button type="button" className={base} title={row.doing || row.name} onClick={show}>
      <AgentMark agent={row.agent} className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{row.name}</span>
        <span className={`block truncate text-[11px] ${row.stuck ? "text-warn" : "text-faint"}`}>{row.doing}</span>
      </span>
      <span title={row.status} className={`shrink-0 ${tone.className}`}><StatusIcon status={row.status} /></span>
    </button>
  );
}
