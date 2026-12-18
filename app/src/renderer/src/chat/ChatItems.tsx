import { useEffect, useRef, useState, type ReactNode, type UIEvent } from "react";
import type { ChatItem } from "@shared/chat";
import type { Agent } from "@shared/terminal";
import { SignInLink } from "../settings/SignInLink";
import type { FollowItem } from "@shared/queries";
import { Button } from "../components/Button";
import { CheckIcon, CloseIcon, DownIcon, SpinnerIcon, WarningIcon } from "../components/icons";
import { Markdown } from "../components/Markdown";
import { followsAfterScroll } from "./scrollEnd";

// Follows the newest message while you are at the end, also as an answer grows; scrolled up, a button brings you back.
export function StickyScroll({ newest, className, children }: { newest: unknown; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const lastTop = useRef(0);
  const [away, setAway] = useState(false);
  const toEnd = () => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  useEffect(() => {
    if (stuck.current) toEnd();
  }, [newest]);
  useEffect(() => {
    const inner = ref.current?.firstElementChild;
    if (!inner) return;
    const observer = new ResizeObserver(() => { if (stuck.current) toEnd(); });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    stuck.current = followsAfterScroll(stuck.current, lastTop.current, el.scrollTop, el.scrollHeight, el.clientHeight);
    lastTop.current = el.scrollTop;
    setAway(!stuck.current);
  };
  return (
    <div className="relative min-h-0 flex-1">
      <div ref={ref} onScroll={onScroll} className={`absolute inset-0 overflow-y-auto [overflow-anchor:none] ${className}`}>{children}</div>
      {away && (
        <button type="button" aria-label="Go to the latest message" title="Go to the latest message"
          onClick={() => { stuck.current = true; setAway(false); toEnd(); }}
          className="absolute bottom-4 left-1/2 grid size-9 -translate-x-1/2 cursor-pointer place-items-center rounded-full border border-border-focus bg-bar text-muted shadow-lg shadow-black/30 hover:text-bright">
          <DownIcon className="size-4" />
        </button>
      )}
    </div>
  );
}

/** One step of a conversation: your message, the agent's answer (Markdown), a tool it used, what it asks to be
 *  allowed (`chatId`: the chat it is answered in), a note (`agent`: whom to sign in when it says that is needed). */
export function ChatItemView({ chatId = "", agent, item }: { chatId?: string; agent?: Agent; item: ChatItem | FollowItem }) {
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
      return (
        <li className={`self-center text-body ${item.tone === "error" ? "text-err" : "text-muted"}`}>
          {item.text}
          {item.tone === "error" && <SignInLink agent={agent} text={item.text} />}
        </li>
      );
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
