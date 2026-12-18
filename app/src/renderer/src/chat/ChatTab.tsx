import { useState } from "react";
import type { ChatState } from "@shared/chat";
import { Composer } from "../components/Composer";
import { SpinnerIcon } from "../components/icons";
import { modelLabel } from "../sheets/agent/requestRules";
import { AGENT_NAMES, continueChat, useChats } from "../store/chats";
import type { Tab } from "../store/tabs";
import { chatField, useChatDrafts } from "./chatInput";
import { ChatItemView, StickyScroll } from "./ChatItems";
import { chatTitle } from "./chatTitle";

/** A chat with Claude or Codex: a line naming it, the conversation (your messages, the agent's answers, the tools it
 *  uses and what it asks to be allowed), and the window's message field. */
export function ChatTab({ tab }: { tab: Tab }) {
  const id = tab.chat ?? "";
  const chat = useChats((s) => s.chats[id]);
  if (!chat) return <p className="p-6 text-body text-muted">Starting…</p>;
  const name = chatTitle(chat);
  return (
    <div className="absolute inset-0 flex flex-col bg-bg">
      <Conversation chat={chat} />
      <ChatInput chat={chat} name={name} />
    </div>
  );
}

function Conversation({ chat }: { chat: ChatState }) {
  return (
    <StickyScroll newest={chat.items} className="px-4 py-4">
      <ol aria-label="Conversation" className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        {chat.items.map((item) => <ChatItemView key={item.id} chatId={chat.id} agent={chat.agent} item={item} />)}
        {chat.status === "working" && (
          <li className="flex items-center gap-2 text-body text-muted"><SpinnerIcon className="size-4 text-accent" />{`${AGENT_NAMES[chat.agent]} is working…`}</li>
        )}
        {!chat.items.length && chat.status !== "working" && (
          <li className="py-10 text-center text-headline font-semibold text-bright">{`What should ${AGENT_NAMES[chat.agent]} do here?`}</li>
        )}
      </ol>
    </StickyScroll>
  );
}

function ChatInput({ chat, name }: { chat: ChatState; name: string }) {
  const text = useChatDrafts((s) => s.drafts[chat.id] ?? "");
  const field = chatField(chat.id, () => name);
  const ended = chat.status === "ended";
  const [resuming, setResuming] = useState(false);
  // writing in an ended chat picks it up again, then sends
  const send = async () => {
    const sent = text.trim();
    if (!sent || resuming) return;
    if (ended) {
      setResuming(true);
      const ok = await continueChat(chat);
      setResuming(false);
      if (!ok) return;
    }
    void window.terminall.chat.send(chat.id, sent);
    if ((useChatDrafts.getState().drafts[chat.id] ?? "").trim() === sent) useChatDrafts.getState().set(chat.id, "");
  };
  const busy = chat.status === "working" || chat.status === "waiting";
  return (
    <div className="shrink-0 px-4 pt-2 pb-4">
      <div className="mx-auto w-full max-w-3xl">
        <Composer boxRef={(el) => { field.box.current = el; }} value={text} onChange={(v) => useChatDrafts.getState().set(chat.id, v)}
          label={`Message to ${AGENT_NAMES[chat.agent]}`} placeholder={ended ? `Message ${AGENT_NAMES[chat.agent]} to continue this chat` : `Message ${AGENT_NAMES[chat.agent]}`}
          voice={field} rows={2} enterSends
          send={{ label: "Send", run: () => void send(), can: Boolean(text.trim()) && !resuming, busy: resuming,
            stop: busy ? { label: `Stop ${AGENT_NAMES[chat.agent]}`, run: () => void window.terminall.chat.interrupt(chat.id) } : undefined }}
          model={<span className="flex h-8 items-center px-2.5 text-body text-muted" title="The chat's model">
            {chat.model ? modelLabel(chat.model) : AGENT_NAMES[chat.agent]}</span>} />
      </div>
    </div>
  );
}
