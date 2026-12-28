import { agentShort } from "@shared/agents";
import { keepSame } from "@shared/keepSame";
import { create } from "zustand";
import type { ChatAgent, ChatStarted, ChatState } from "@shared/chat";
import { chatTitle } from "../chat/chatTitle";
import { askToConfirm } from "../dialogs/confirm";
import { chatTabId, useTabs } from "./tabs";
import { warn } from "../feedback/feedback";
import { openSettings } from "../settings/openSettings";


interface ChatsStore {
  /** Every chat: running ones and the ones kept from before, newest first. */
  chats: Record<string, ChatState>;
  receive(state: ChatState): void;
  drop(id: string): void;
}

/** The chats the main process runs or keeps, as it last sent them. */
export const useChats = create<ChatsStore>()((set) => ({
  chats: {},
  // a new chat goes first; one already listed keeps its place, so rows don't jump while agents stream
  // its unchanged messages keep their objects, so a streaming answer redraws only itself
  receive: (incoming) => set((s) => {
    const state = keepSame(s.chats[incoming.id], incoming);
    if (state === s.chats[incoming.id]) return s;
    return { chats: incoming.id in s.chats ? { ...s.chats, [incoming.id]: state } : { [incoming.id]: state, ...s.chats } };
  }),
  drop: (id) => set((s) => {
    const { [id]: _, ...chats } = s.chats;
    return { chats };
  }),
}));

/** Takes the chats there are and every chat's state from now on. */
export function watchChats(): void {
  window.terminall.chat.onState((state) => useChats.getState().receive(state));
  void window.terminall.chat.list().then((list) => {
    const known = useChats.getState().chats;            // a state that came in meanwhile is newer
    useChats.setState({ chats: { ...Object.fromEntries(list.map((c) => [c.id, c])), ...known } });
  });
}

/** Shows a chat in its tab. */
export function openChat(chat: ChatState): void {
  useTabs.getState().openChat(chat.id, chatTitle(chat), chat.workspace);
}

/** Says why a chat didn't start; an agent that isn't installed is installed in Settings, so it opens there. */
export function chatRefused(reply: Extract<ChatStarted, { error: string }>): void {
  warn(reply.error);
  if (reply.notInstalled) openSettings("providers");
}

/** Starts a chat with `agent` in `cwd` and shows it in a tab (under `workspace`, when started from one), with `first`
 *  as its first message when given; returns its tab's id, or null when it couldn't start. */
export async function startChat(agent: ChatAgent, cwd: string, workspace?: string, first = ""): Promise<string | null> {
  const reply = await window.terminall.chat.start({ agent, cwd, workspace });
  if ("error" in reply) { chatRefused(reply); return null; }
  useTabs.getState().openChat(reply.id, chatTitle({ agent, cwd, items: [] }), workspace);
  if (first) void window.terminall.chat.send(reply.id, first);
  return chatTabId(reply.id);
}

/** Continues an ended chat in place: the agent picks its session up again and the conversation stays. Whether it
 *  could. */
export async function continueChat(chat: ChatState): Promise<boolean> {
  const reply = await window.terminall.chat.start({ agent: chat.agent, cwd: chat.cwd, from: chat.id });
  if ("error" in reply) { chatRefused(reply); return false; }
  return true;
}

/** Removes a chat from the list (asking first while its agent works), with its tab. */
export async function forgetChat(chat: ChatState): Promise<void> {
  const busy = chat.status === "working" || chat.status === "waiting";
  if (busy && !(await askToConfirm({ title: "Remove this chat?", body: `${agentShort(chat.agent)} stops what it is doing.`, confirm: "Remove", danger: true }))) return;
  await window.terminall.chat.forget(chat.id);
  useTabs.getState().remove(chatTabId(chat.id));
  if (useTabs.getState().sideChat === chat.id) useTabs.getState().setSideChat(null);   // the side panel's own chat
  useChats.getState().drop(chat.id);
}
