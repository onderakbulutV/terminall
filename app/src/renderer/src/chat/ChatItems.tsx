import { useEffect, useRef, useState, type UIEvent } from "react";
import type { ChatItem } from "@shared/chat";
import type { FollowItem } from "@shared/queries";
import { Button } from "../components/Button";
import { CheckIcon, CloseIcon, SpinnerIcon, WarningIcon } from "../components/icons";
import { Markdown } from "../components/Markdown";

/** Keeps a conversation scrolled to its newest step while you are at the bottom (scroll up to read, and it stays). */
export function useStickToBottom(newest: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [newest]);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };
  return { ref, onScroll };
}

/** One step of a conversation: your message, the agent's answer (Markdown), a tool it used, what it asks to be
 *  allowed (`chatId`: the chat it is answered in), a note. */
export function ChatItemView({ chatId = "", item }: { chatId?: string; item: ChatItem | FollowItem }) {
  switch (item.kind) {
    case "you":
      return <li className="max-w-[80%] self-end rounded-2xl bg-accent/12 px-4 py-2 text-title whitespace-pre-wrap text-bright">{item.text}</li>;
    case "reply":
      return <li className="text-title text-text"><Markdown text={item.text} /></li>;
    case "tool":
      return <ToolRow item={item} />;
    case "thought":
      return <li className="text-body text-muted">{`Thought for ${item.seconds}s`}</li>;
    case "permission":
      return <PermissionCard chatId={chatId} item={item} />;
    case "note":
      return <li className={`self-center text-body ${item.tone === "error" ? "text-err" : "text-muted"}`}>{item.text}</li>;
  }
}

/** A tool call in one line, its output behind Details. */
function ToolRow({ item }: { item: Extract<ChatItem | FollowItem, { kind: "tool" }> }) {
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
