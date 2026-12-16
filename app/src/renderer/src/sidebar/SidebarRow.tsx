import { STATUS_TONE } from "../dashboard/present";
import { CloseIcon, StatusIcon, TerminalIcon } from "../components/icons";
import { showSession } from "../dashboard/showSession";
import { AgentMark } from "../components/ProviderMark";
import { chatStatusIcon, chatStatusLabel } from "../chat/chatStatus";
import { useDashboard } from "../store/dashboard";
import { useTabs } from "../store/tabs";
import { forgetChat, openChat, useChats } from "../store/chats";
import { MenuItem } from "../components/Menu";
import type { SidebarItem } from "./groups";
import { closeSessionItems, sessionMenuItems, useRowMenu } from "./SessionMenu";

/** One session or terminal in a workspace; a click shows its tab in the middle of the window (a session running
 *  outside the app opens in a tab to read; a right click offers to continue it here, and in Other to make a
 *  workspace of its folder). */
export function SidebarRow({ item, active, canAddFolder = false, nested = false }:
  { item: SidebarItem; active: boolean; canAddFolder?: boolean; nested?: boolean }) {
  const { onContextMenu, menu } = useRowMenu((close) =>
    item.kind === "elsewhere" ? [...sessionMenuItems(item.row, canAddFolder, close), ...closeSessionItems(item.row, close)]
    : item.kind === "session" ? closeSessionItems(item.row, close)
    : item.kind === "chat" ? [chatMenuItem(item.chat, close)]
    : []);
  const show = () => {
    if (item.kind === "elsewhere") return showSession(item.row);
    if (item.kind === "chat") {
      const chat = useChats.getState().chats[item.chat];
      return chat ? openChat(chat) : undefined;
    }
    useTabs.getState().select(item.tabId);
    if (item.kind === "session") useDashboard.getState().select(item.row.sid);
  };
  const base = `flex w-full cursor-pointer items-center gap-2.5 rounded-md py-1.5 pr-2 ${nested ? "pl-[46px]" : "pl-7"} text-left text-title ${
    active ? "bg-accent/15 text-bright" : "text-text hover:bg-row-hover"}`;
  if (item.kind === "chat") {
    const status = chatStatusIcon(item.status);
    return (
      <>
        <button type="button" className={base} title={`${item.name}\nRight-click to remove it from the list`} onClick={show} onContextMenu={onContextMenu}>
          <AgentMark agent={item.agent} className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{item.name}</span>
            <span className="block truncate text-body text-muted">{chatStatusLabel(item.status)}</span>
          </span>
          <span className={`shrink-0 ${STATUS_TONE[status].className}`}><StatusIcon status={status} className={status === "working" || status === "input?" ? "size-4" : "size-3"} /></span>
        </button>
        {menu}
      </>
    );
  }
  if (item.kind === "terminal") {
    return (
      <button type="button" className={base} title={item.name} onClick={show}>
        <TerminalIcon className="size-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
      </button>
    );
  }
  const { row } = item;
  const tone = STATUS_TONE[row.status];
  const where = item.kind === "elsewhere" ? "\nRuns outside terminALL: right-click to continue it here" : "";
  const button = (
    <button type="button" className={base} title={`${row.doing || row.name}${where}`} onClick={show} onContextMenu={onContextMenu}>
      <AgentMark agent={row.agent} className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{row.name}</span>
        <span className={`block truncate text-body ${row.stuck ? "text-warn" : "text-muted"}`}>{row.doing}</span>
      </span>
      <span title={row.status} className={`shrink-0 ${tone.className}`}><StatusIcon status={row.status} className={row.status === "working" || row.status === "input?" ? "size-4" : "size-3"} /></span>
    </button>
  );
  return <>{button}{menu}</>;
}

/** A chat's right-click entry: remove it from the list. */
function chatMenuItem(id: string, close: () => void) {
  return (
    <MenuItem key="remove" icon={<CloseIcon className="size-4" />}
      onClick={() => { close(); const chat = useChats.getState().chats[id]; if (chat) void forgetChat(chat); }}>
      Remove from the list
    </MenuItem>
  );
}
