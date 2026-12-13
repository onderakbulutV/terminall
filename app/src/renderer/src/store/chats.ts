import { create } from "zustand";
import type { ChatAgent, ChatState } from "@shared/chat";
import { folderName } from "@shared/workspaces";
import { useTabs, type Tab } from "./tabs";
import { notify } from "./toasts";

interface ChatsStore {
  chats: Record<string, ChatState>;
  receive(state: ChatState): void;
}

/** The chats the main process runs, as it last sent them. */
export const useChats = create<ChatsStore>()((set) => ({
  chats: {},
  receive: (state) => set((s) => ({ chats: { ...s.chats, [state.id]: state } })),
}));

/** Takes every chat's state from now on. */
export function watchChats(): void {
  window.terminall.chat.onState((state) => useChats.getState().receive(state));
}

export const AGENT_NAMES: Record<ChatAgent, string> = { claude: "Claude", codex: "Codex" };

/** Starts a chat with `agent` in `cwd` and shows it in a tab (under `workspace`, when started from one). */
export async function startChat(agent: ChatAgent, cwd: string, workspace?: string): Promise<void> {
  const reply = await window.terminall.chat.start({ agent, cwd });
  if ("error" in reply) { notify(reply.error, "warning", 5); return; }
  useTabs.getState().openChat(reply.id, `${AGENT_NAMES[agent]} · ${folderName(cwd)}`, workspace);
}

/** Continues an ended chat in its tab: the agent picks its session up again, and the conversation stays. */
export async function continueChat(tab: Tab, chat: ChatState): Promise<void> {
  const reply = await window.terminall.chat.start({ agent: chat.agent, cwd: chat.cwd, resume: chat.sessionId, from: chat.id });
  if ("error" in reply) { notify(reply.error, "warning", 5); return; }
  const tabs = useTabs.getState();
  tabs.remove(tab.id);
  tabs.openChat(reply.id, tab.name, tab.workspace);
}
