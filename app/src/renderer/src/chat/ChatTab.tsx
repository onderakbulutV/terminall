import { useEffect, useRef, useState } from "react";
import type { ChatItem, ChatState } from "@shared/chat";
import { Button, IconOnlyButton } from "../components/Button";
import { Composer } from "../components/Composer";
import { Markdown } from "../components/Markdown";
import { CheckIcon, CloseIcon, SpinnerIcon, StatusIcon, TerminalIcon, WarningIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import { closeTab } from "../components/TabStrip";
import { modelLabel } from "../sheets/agent/requestRules";
import { AGENT_NAMES, continueChat, useChats } from "../store/chats";
import { chatTitle } from "./chatTitle";
import { useChatPanels } from "./chatPanel";
import { ChatTerminal } from "./ChatTerminal";
import type { Tab } from "../store/tabs";
import { chatStatusIcon, chatStatusLabel } from "./chatStatus";
import { chatField, useChatDrafts } from "./chatInput";

/** A chat with Claude or Codex: a line naming it, the conversation (your messages, the agent's answers, the tools it
 *  uses and what it asks to be allowed), and the window's message field. */
export function ChatTab({ tab }: { tab: Tab }) {
  const id = tab.chat ?? "";
  const chat = useChats((s) => s.chats[id]);
  const terminalShown = useChatPanels((s) => Boolean(s.panels[id]?.shown));
  if (!chat) return <p className="p-6 text-body text-muted">Starting…</p>;
  const name = chatTitle(chat);
  return (
    <div className="absolute inset-0 flex bg-bg">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-10 shrink-0 items-center gap-2.5 border-b border-border pr-2 pl-4">
          <AgentMark agent={chat.agent} className="size-4 shrink-0" />
          <span className="min-w-0 truncate text-title text-bright" title={`${name}\n${chat.cwd}`}>{name}</span>
          <span className="flex shrink-0 items-center gap-1.5 text-body text-muted">
            <StatusIcon status={chatStatusIcon(chat.status)} className={chat.status === "working" || chat.status === "waiting" ? "size-4" : "size-3"} />
            {chatStatusLabel(chat.status)}
          </span>
          <span className="flex-1" />
          <IconOnlyButton label={terminalShown ? "Hide the terminal" : "Show a terminal in this folder"} size="sm" aria-pressed={terminalShown}
            onClick={() => useChatPanels.getState().toggle(chat.id, chat.cwd)}>
            <TerminalIcon className="size-4" />
          </IconOnlyButton>
          <IconOnlyButton label="Close the chat (⌘W)" size="sm" onClick={() => void closeTab(tab)}><CloseIcon className="size-4" /></IconOnlyButton>
        </header>
        <Conversation chat={chat} />
        <ChatInput chat={chat} name={name} />
      </div>
      <ChatTerminal chat={chat.id} cwd={chat.cwd} />
    </div>
  );
}

function Conversation({ chat }: { chat: ChatState }) {
  const scroller = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  useEffect(() => {                                    // follow the newest words while you are at the bottom
    const el = scroller.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [chat.items]);
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
      onScroll={(e) => { const el = e.currentTarget; stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
      <ol aria-label="Conversation" className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        {chat.items.map((item) => <Item key={item.id} chatId={chat.id} item={item} />)}
        {chat.status === "working" && (
          <li className="flex items-center gap-2 text-body text-muted"><SpinnerIcon className="size-4 text-accent" />{`${AGENT_NAMES[chat.agent]} is working…`}</li>
        )}
        {!chat.items.length && chat.status !== "working" && (
          <li className="py-10 text-center text-headline font-semibold text-bright">{`What should ${AGENT_NAMES[chat.agent]} do here?`}</li>
        )}
      </ol>
    </div>
  );
}

function Item({ chatId, item }: { chatId: string; item: ChatItem }) {
  switch (item.kind) {
    case "you":
      return <li className="max-w-[80%] self-end rounded-2xl bg-accent/12 px-4 py-2 text-title whitespace-pre-wrap text-bright">{item.text}</li>;
    case "reply":
      return <li className="text-title text-text"><Markdown text={item.text} /></li>;
    case "tool":
      return <ToolRow item={item} />;
    case "permission":
      return <PermissionCard chatId={chatId} item={item} />;
    case "note":
      return <li className={`self-center text-body ${item.tone === "error" ? "text-err" : "text-muted"}`}>{item.text}</li>;
  }
}

/** A tool call in one line, its output behind Details. */
function ToolRow({ item }: { item: Extract<ChatItem, { kind: "tool" }> }) {
  const [open, setOpen] = useState(false);
  const mark = item.status === "running" ? <SpinnerIcon className="size-4 text-accent" />
    : item.status === "error" ? <WarningIcon className="size-4 text-err" /> : <CheckIcon className="size-4 text-ok" />;
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2 text-body">
        {mark}
        <span className="shrink-0 font-medium text-bright">{item.tool}</span>
        <span className="min-w-0 truncate font-mono text-muted" title={item.summary}>{item.summary}</span>
        {item.output && (
          <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)} className="ml-auto">
            {open ? "Hide" : "Details"}
          </Button>
        )}
      </div>
      {open && <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-bar p-3 font-mono text-body whitespace-pre-wrap text-muted">{item.output}</pre>}
    </li>
  );
}

/** Claude asks to use a tool: what it wants to do, and Allow or Deny. */
function PermissionCard({ chatId, item }: { chatId: string; item: Extract<ChatItem, { kind: "permission" }> }) {
  const answer = (allow: boolean) => void window.terminall.chat.answer(chatId, item.id, allow);
  if (item.answer === "allowed") return null;             // its tool call shows what happened
  if (item.answer) {
    return (
      <li className="flex items-center gap-2 text-body text-muted">
        <CloseIcon className="size-4 text-err" />
        {`Denied ${item.tool}`}
        <span className="min-w-0 truncate font-mono">{item.summary}</span>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-warn/50 bg-panel px-4 py-3">
      <p className="text-title text-bright">{`Allow ${item.tool}?`}</p>
      <pre className="max-h-60 overflow-auto rounded-lg bg-bar p-3 font-mono text-body whitespace-pre-wrap text-text">{item.detail}</pre>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => answer(true)}>Allow</Button>
        <Button onClick={() => answer(false)}>Deny</Button>
      </div>
    </li>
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
