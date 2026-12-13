import type { ReactNode } from "react";
import { STATUS_TONE } from "../dashboard/present";
import { useDashboard } from "../store/dashboard";
import { useTabs, type Tab } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import { CloseIcon, OverviewIcon, PlusIcon, StatusIcon, TerminalIcon, ViewIcon } from "./icons";
import { askToConfirm } from "../dialogs/confirm";
import { closeQuestion } from "../terminal/closeQuestion";
import { useChats } from "../store/chats";
import { chatStatusIcon } from "../chat/chatStatus";
import { chatTitle } from "../chat/chatTitle";
import { useChatPanels } from "../chat/chatPanel";

/** Closes a tab (a terminal's ends its shell too, a chat's ends the chat, which stays in the sidebar); a terminal
 *  with a session still running in it, or a busy chat, asks first. */
export async function closeTab(tab: Tab): Promise<void> {
  const chat = tab.kind === "chat" && tab.chat ? useChats.getState().chats[tab.chat] : undefined;
  const question = closeQuestion(tab, useDashboard.getState().state?.sessions ?? [], chat?.status);
  if (question && !(await askToConfirm(question))) return;
  if (tab.kind === "terminal") terminals.close(tab.id);
  else {
    if (tab.chat) { void window.terminall.chat.close(tab.chat); useChatPanels.getState().end(tab.chat); }
    useTabs.getState().remove(tab.id);
  }
}

/** The tabs along the top of the window, in the order they were opened, with New terminal at the end. */
export function TabStrip() {
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const select = useTabs((s) => s.select);
  const rows = useDashboard((s) => s.state?.sessions);
  const chats = useChats((s) => s.chats);

  return (
    <div className="flex min-w-0 flex-1 items-stretch">
      <div role="tablist" aria-label="Open tabs" className="flex min-w-0 items-stretch overflow-x-auto">
        {tabs.map((tab) => {
          // a terminal running a Claude Code or Codex session is named after it, with its status
          const session = tab.kind === "terminal" ? rows?.find((r) => r.live && r.terminal === tab.id) : undefined;
          const tone = session ? STATUS_TONE[session.status] : null;
          const chat = tab.kind === "chat" && tab.chat ? chats[tab.chat] : undefined;
          const label = session?.name || (chat ? chatTitle(chat) : "") || tab.title || tab.name;
          const icon: ReactNode = tone
            ? <span className={tone.className}><StatusIcon status={session!.status} /></span>
            : chat ? <span className={STATUS_TONE[chatStatusIcon(chat.status)].className}><StatusIcon status={chatStatusIcon(chat.status)} /></span>
            : tab.kind === "terminal" ? <TerminalIcon /> : tab.kind === "overview" ? <OverviewIcon /> : <ViewIcon />;
          const active = tab.id === activeId;
          return (
            <div key={tab.id}
              onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); void closeTab(tab); } }}
              className={`no-drag group flex max-w-56 min-w-0 items-center border-r border-border text-xs ${
                active ? "border-t-2 border-t-accent bg-bg text-bright" : "border-t-2 border-t-transparent text-muted hover:text-bright"}`}>
              <button type="button" role="tab" aria-selected={active} title={label} onClick={() => select(tab.id)}
                className="flex h-full min-w-0 cursor-pointer items-center gap-2 pr-1 pl-3">
                <span className="shrink-0 text-muted">{icon}</span>
                <span className="truncate">{label}</span>
              </button>
              <button type="button" aria-label={`Close ${label}`} title="Close (⌘W)" onClick={() => void closeTab(tab)}
                className={`mr-1.5 grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright focus-visible:opacity-100 ${
                  active ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
                <CloseIcon />
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" aria-label="New terminal" title="New terminal (⌘T)" onClick={() => terminals.open()}
        className="no-drag grid w-9 shrink-0 cursor-pointer place-items-center text-muted hover:bg-row-hover hover:text-bright">
        <PlusIcon />
      </button>
    </div>
  );
}
