import type { SessionRow } from "@shared/dashboard";
import { modelLabel } from "../sheets/agent/requestRules";
import { useDashboard } from "../store/dashboard";
import type { Tab } from "../store/tabs";
import { terminalField, useTerminalDrafts } from "../terminal/sessionInput";
import { terminals } from "../terminal/sessions";
import { Composer } from "./Composer";
import { CloseIcon, StatusIcon, TerminalIcon } from "./icons";
import { IconOnlyButton } from "./Button";
import { closeTab } from "./TabStrip";
import { AgentMark } from "./ProviderMark";
import { TerminalView } from "./TerminalView";
import { STATUS_TONE } from "../dashboard/present";
import { ChatBesideButton } from "../panes/ChatBesideButton";
import { ToMiddleButton } from "../panes/ToMiddleButton";

/** A terminal tab: a line naming what runs in it, the terminal, and, while it runs Claude Code or Codex, the
 *  window's message field under it (what you send is typed into the session). */
export function TerminalPane({ tab, active }: { tab: Tab; active: boolean }) {
  const row = useDashboard((s) => s.state?.sessions.find((r) => r.live && r.terminal === tab.id) ?? null);
  return (
    <div hidden={!active} className="absolute inset-0 flex flex-col bg-bg">
      <header className="flex h-10 shrink-0 items-center gap-2.5 border-b border-border pr-2 pl-4">
        {row ? <AgentMark agent={row.agent} className="size-4 shrink-0" /> : <TerminalIcon className="size-4 shrink-0 text-muted" />}
        <span className="min-w-0 truncate text-title text-bright">{row?.name || tab.title || tab.name}</span>
        {row && (
          <span className={`flex shrink-0 items-center gap-1.5 text-body ${STATUS_TONE[row.status].className}`}>
            <StatusIcon status={row.status} className={row.status === "working" || row.status === "input?" ? "size-4" : "size-3"} />
            <span className="font-normal">{row.status === "input?" ? "waiting for you" : row.status}</span>
          </span>
        )}
        <span className="flex-1" />
        {row?.project && <span className="truncate text-body text-muted">{row.project}</span>}
        <ChatBesideButton tab={tab} cwd={row?.cwd || terminals.get(tab.id)?.cwd} agent={row?.agent} />
        <ToMiddleButton tabId={tab.id} />
        <IconOnlyButton label="Close the terminal (⌘W)" size="sm" onClick={() => void closeTab(tab)}>
          <CloseIcon className="size-4" />
        </IconOnlyButton>
      </header>
      <div className="relative min-h-0 flex-1">
        <TerminalView id={tab.id} active={active} />
      </div>
      {row && <SessionInput id={tab.id} row={row} />}
    </div>
  );
}

/** The message field under a session's terminal: ⌘Enter types the message into it; its model is shown beside the
 *  microphone. */
function SessionInput({ id, row }: { id: string; row: SessionRow }) {
  const text = useTerminalDrafts((s) => s.drafts[id] ?? "");
  const field = terminalField(id, () => row.name);
  const send = () => {
    const sent = text.trim();
    if (!sent) return;
    terminals.get(id)?.type(sent);
    if ((useTerminalDrafts.getState().drafts[id] ?? "").trim() === sent) useTerminalDrafts.getState().set(id, "");
  };
  return (
    <div className="shrink-0 px-4 pt-2 pb-4">
      <div className="mx-auto w-full max-w-3xl">
        <Composer boxRef={(el) => { field.box.current = el; }} value={text} onChange={(v) => useTerminalDrafts.getState().set(id, v)}
          label={`Message to ${row.name}`} placeholder={`Message ${row.name}`} voice={field}
          send={{ label: "Send", run: send, can: Boolean(text.trim()) }}
          model={row.model ? <span className="flex h-8 items-center px-2.5 text-body text-muted" title="The session's model">{modelLabel(row.model)}</span> : null} />
      </div>
    </div>
  );
}
