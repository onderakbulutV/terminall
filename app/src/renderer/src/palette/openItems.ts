import { agentShort } from "@shared/agents";
import type { ChatState } from "@shared/chat";
import type { SessionRow } from "@shared/dashboard";
import type { FileRef } from "@shared/files";
import { folderName } from "@shared/workspaces";
import { chatStatusLabel } from "../chat/chatStatus";
import { chatTitle } from "../chat/chatTitle";
import { showSession } from "../dashboard/showSession";
import { fileName, fileTabId } from "../files/fileKinds";
import { openChat } from "../store/chats";
import { terminalTabs, useTabs, type Tab } from "../store/tabs";
import type { PaletteItem } from "./item";

const words = (...parts: string[]) => parts.filter(Boolean).join(" · ");

export const sessionItems = (rows: SessionRow[]): PaletteItem[] => rows.map((row) => ({
  id: `session:${row.sid}`, group: "Sessions", icon: row.agent, label: row.name, sub: words(row.project, row.status, row.doing),
  section: row.attention ? "Waiting for you" : row.live ? "Open now" : undefined, run: () => showSession(row),
}));

export const chatItems = (chats: ChatState[]): PaletteItem[] => chats.map((chat) => ({
  id: `chat:${chat.id}`, group: "Chats", icon: "chat", label: chatTitle(chat),
  sub: words(agentShort(chat.agent), folderName(chat.cwd), chatStatusLabel(chat.status)),
  section: chat.status === "waiting" ? "Waiting for you" : chat.status === "ended" ? undefined : "Open now", run: () => openChat(chat),
}));

/** The terminals with no session in them: one that runs a session is found as the session. */
export function terminalItems(tabs: Tab[], rows: SessionRow[]): PaletteItem[] {
  const running = new Set(rows.filter((r) => r.live).map((r) => r.terminal));
  return terminalTabs(tabs).filter((t) => !running.has(t.id)).map((t) => ({
    id: `terminal:${t.id}`, group: "Terminals", icon: "terminal", label: t.title || t.name, sub: "", section: "Open now",
    run: () => useTabs.getState().select(t.id),
  }));
}

export const fileItems = (files: FileRef[]): PaletteItem[] => files.map((ref) => ({
  id: fileTabId(ref), group: "Files", icon: "file", label: fileName(ref.path),
  sub: [folderName(ref.root), ...ref.path.split("/").slice(0, -1)].join("/"),
  run: () => useTabs.getState().openFile(fileTabId(ref), ref, fileName(ref.path)),
}));
