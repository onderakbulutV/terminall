import type { ReactNode } from "react";
import type { ChatState } from "@shared/chat";
import type { SessionRow } from "@shared/dashboard";
import { chatStatusIcon } from "../chat/chatStatus";
import { chatTitle } from "../chat/chatTitle";
import { STATUS_TONE } from "../dashboard/present";
import type { Tab } from "../store/tabs";
import { BranchIcon, ChatIcon, OverviewIcon, StatusIcon, TerminalIcon, ViewIcon } from "./icons";

/** A tab's name and icon, wherever it is shown (the strip along the top, the side panel's own strip): a terminal
 *  running a Claude Code or Codex session is named after it with its status, a chat after its title with its state. */
export function tabLook(tab: Tab, rows: SessionRow[] | undefined, chats: Record<string, ChatState>): { label: string; icon: ReactNode } {
  const session = tab.kind === "terminal" ? rows?.find((r) => r.live && r.terminal === tab.id) : undefined;
  const tone = session ? STATUS_TONE[session.status] : null;
  const chat = tab.kind === "chat" && tab.chat ? chats[tab.chat] : undefined;
  const label = session?.name || (chat ? chatTitle(chat) : "") || tab.title || tab.name;
  const icon: ReactNode = tone
    ? <span className={tone.className}><StatusIcon status={session!.status} /></span>
    : chat ? <span className={STATUS_TONE[chatStatusIcon(chat.status)].className}><StatusIcon status={chatStatusIcon(chat.status)} /></span>
    : tab.kind === "terminal" ? <TerminalIcon /> : tab.kind === "overview" ? <OverviewIcon /> : tab.kind === "follow" ? <ChatIcon /> : tab.kind === "git" ? <BranchIcon /> : <ViewIcon />;
  return { label, icon };
}
