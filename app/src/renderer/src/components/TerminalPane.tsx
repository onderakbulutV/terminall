import { useDashboard } from "../store/dashboard";
import type { Tab } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import { CloseIcon, StatusIcon, TerminalIcon } from "./icons";
import { IconOnlyButton } from "./Button";
import { closeTab } from "./TabStrip";
import { AgentMark } from "./ProviderMark";
import { TerminalView } from "./TerminalView";
import { STATUS_TONE } from "../dashboard/present";
import { ChatBesideButton } from "../panes/ChatBesideButton";
import { tabDragSource } from "../panes/tabDrag";
import { ToMiddleButton } from "../panes/ToMiddleButton";

/** A terminal tab: a line naming what runs in it, and the terminal, where you type. While it runs Claude Code or
 *  Codex, its session can be followed as a chat beside it. */
export function TerminalPane({ tab, active }: { tab: Tab; active: boolean }) {
  const row = useDashboard((s) => s.state?.sessions.find((r) => r.live && r.terminal === tab.id) ?? null);
  return (
    <div hidden={!active} className="absolute inset-0 flex flex-col bg-bg">
      <header {...tabDragSource(tab.id, row?.name || tab.title || tab.name)} className="flex h-10 shrink-0 cursor-grab items-center gap-2.5 border-b border-border pr-2 pl-4 active:cursor-grabbing">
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
        <ChatBesideButton tab={tab} cwd={row?.cwd || terminals.get(tab.id)?.cwd} session={row} />
        <ToMiddleButton tabId={tab.id} />
        <IconOnlyButton label="Close the terminal (⌘W)" size="sm" onClick={() => void closeTab(tab)}>
          <CloseIcon className="size-4" />
        </IconOnlyButton>
      </header>
      <div className="relative min-h-0 flex-1">
        <TerminalView id={tab.id} active={active} />
      </div>
    </div>
  );
}
