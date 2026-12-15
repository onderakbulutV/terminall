import { STATUS_TONE } from "../dashboard/present";
import { IconOnlyButton } from "../components/Button";
import { Composer } from "../components/Composer";
import { CloseIcon, StatusIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import { closeTab } from "../components/TabStrip";
import { modelLabel } from "../sheets/agent/requestRules";
import { useQuery } from "../sheets/useQuery";
import { useDashboard } from "../store/dashboard";
import { useTabs, type Tab } from "../store/tabs";
import { hasTerminalTab, statusBesideName } from "../status/workingMark";
import { terminalField, useTerminalDrafts } from "../terminal/sessionInput";
import { terminals } from "../terminal/sessions";
import { tabDragSource } from "../panes/tabDrag";
import { ChatItemView, StickyScroll } from "./ChatItems";

/** How often the conversation is read again from the session's transcript. */
const EVERY_MS = 1000;

/** "thinking…" → "Thinking…": what it is doing, as a sentence. */
const sentence = (doing: string): string => doing.charAt(0).toUpperCase() + doing.slice(1);

/** A Claude Code or Codex session running in a terminal, followed as a chat: its messages, answers and tools as they
 *  come, with its status. You work in its terminal; a message written here is typed into it. */
export function FollowTab({ tab }: { tab: Tab }) {
  const sid = tab.sid ?? "";
  const row = useDashboard((s) => s.state?.sessions.find((r) => r.sid === sid) ?? null);
  const loaded = useQuery("follow", { sid }, EVERY_MS);
  const followed = loaded.state === "ready" ? loaded.value : null;
  const items = followed?.items ?? [];
  const name = row?.name || tab.name;
  const status = row?.status ?? "closed";
  const terminal = row?.live && row.terminal && terminals.get(row.terminal) ? row.terminal : null;
  const tabOpen = useTabs((s) => hasTerminalTab(row?.terminal, s.tabs.map((t) => t.id)));
  return (
    <div className="absolute inset-0 flex flex-col bg-bg">
      <header {...tabDragSource(tab.id, name)} className="flex h-10 shrink-0 cursor-grab items-center gap-2.5 border-b border-border pr-2 pl-4 active:cursor-grabbing">
        {row && <AgentMark agent={row.agent} className="size-4 shrink-0" />}
        <span className="min-w-0 truncate text-title text-bright" title={row?.cwd || name}>{name}</span>
        {statusBesideName(status, tabOpen) && (
          <span className={`flex shrink-0 items-center gap-1.5 text-body ${STATUS_TONE[status].className}`}>
            <StatusIcon status={status} className={status === "working" || status === "input?" ? "size-4" : "size-3"} />
            <span className="font-normal">{status === "input?" ? "waiting for you" : status}</span>
          </span>
        )}
        <span className="flex-1" />
        <IconOnlyButton label="Close (⌘W)" size="sm" onClick={() => void closeTab(tab)}><CloseIcon className="size-4" /></IconOnlyButton>
      </header>
      <StickyScroll newest={items} className="px-4 py-4">
        <ol aria-label={`${name}, followed`} className="mx-auto flex w-full max-w-3xl flex-col gap-3">
          {items.map((item) => <ChatItemView key={item.id} item={item} />)}
          {followed && followed.now !== "idle" && <NowLine now={followed.now} doing={followed.doing} />}
          {loaded.state === "ready" && !followed && <li className="py-10 text-center text-body text-muted">This session isn't listed any more.</li>}
          {followed && !items.length && followed.now === "idle" && (
            <li className="py-10 text-center text-body text-muted">Nothing yet. What you do in its terminal shows here.</li>
          )}
        </ol>
      </StickyScroll>
      {terminal && row && <FollowInput terminal={terminal} agent={row.agent === "codex" ? "Codex" : "Claude Code"} model={row.model} />}
    </div>
  );
}

/** What the session is doing now, under its last step: thinking, the tool it runs, or waiting for your answer. */
function NowLine({ now, doing }: { now: "working" | "waiting"; doing: string }) {
  return now === "waiting" ? (
    <li className="flex min-w-0 items-center gap-2 text-body text-warn">
      <StatusIcon status="input?" className="size-4 shrink-0" />
      <span className="min-w-0 truncate" title={doing}>{`${sentence(doing)} (in its terminal)`}</span>
    </li>
  ) : (
    <li className="flex min-w-0 items-center gap-2 text-body text-muted">
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center"><span className="size-1.5 rounded-full bg-accent" /></span>
      <span className="min-w-0 truncate" title={doing}>{sentence(doing || "working…")}</span>
    </li>
  );
}

/** The message field under a followed session: what you send is typed into its terminal, as if you typed it there. */
function FollowInput({ terminal, agent, model }: { terminal: string; agent: string; model: string }) {
  const text = useTerminalDrafts((s) => s.drafts[terminal] ?? "");
  const field = terminalField(terminal, () => agent);
  const send = () => {
    const sent = text.trim();
    if (!sent) return;
    terminals.get(terminal)?.type(sent);
    if ((useTerminalDrafts.getState().drafts[terminal] ?? "").trim() === sent) useTerminalDrafts.getState().set(terminal, "");
  };
  return (
    <div className="shrink-0 px-4 pt-2 pb-4">
      <div className="mx-auto w-full max-w-3xl">
        <Composer boxRef={(el) => { field.box.current = el; }} value={text} onChange={(v) => useTerminalDrafts.getState().set(terminal, v)}
          label={`Message to ${agent}`} placeholder={`Message ${agent} in its terminal`} voice={field} rows={2} enterSends
          send={{ label: "Send", run: send, can: Boolean(text.trim()) }}
          model={model ? <span className="flex h-8 items-center px-2.5 text-body text-muted" title="The session's model">{modelLabel(model)}</span> : null} />
      </div>
    </div>
  );
}
