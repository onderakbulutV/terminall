import type { ReactNode } from "react";
import { STATUS_TONE } from "../dashboard/present";
import { useDashboard } from "../store/dashboard";
import { useTabs, type Tab } from "../store/tabs";
import { terminals } from "../terminal/sessions";
import { CloseIcon, OverviewIcon, PlusIcon, TerminalIcon, ViewIcon } from "./icons";

/** Closes a tab: a terminal's ends its shell too. */
export function closeTab(tab: Tab): void {
  if (tab.kind === "terminal") terminals.close(tab.id);
  else useTabs.getState().remove(tab.id);
}

/** The tabs over the middle of the window, in the order they were opened, with New terminal at the end. */
export function TabStrip() {
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const select = useTabs((s) => s.select);
  const rows = useDashboard((s) => s.state?.sessions);

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-bar">
      <div role="tablist" aria-label="Open tabs" className="flex min-w-0 items-stretch overflow-x-auto">
        {tabs.map((tab) => {
          // a terminal running a Claude Code or Codex session is named after it, with its status
          const session = tab.kind === "terminal" ? rows?.find((r) => r.live && r.terminal === tab.id) : undefined;
          const tone = session ? STATUS_TONE[session.status] : null;
          const label = session?.name || tab.title || tab.name;
          const icon: ReactNode = tone
            ? <span aria-label={session!.status} className={`text-[10px] ${tone.className}`}>{tone.dot}</span>
            : tab.kind === "terminal" ? <TerminalIcon /> : tab.kind === "overview" ? <OverviewIcon /> : <ViewIcon />;
          const active = tab.id === activeId;
          return (
            <div key={tab.id}
              onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(tab); } }}
              className={`group flex max-w-56 min-w-0 items-center border-r border-border text-xs ${
                active ? "border-t-2 border-t-accent bg-bg text-bright" : "border-t-2 border-t-transparent text-muted hover:text-bright"}`}>
              <button type="button" role="tab" aria-selected={active} title={label} onClick={() => select(tab.id)}
                className="flex h-full min-w-0 cursor-pointer items-center gap-2 pr-1 pl-3">
                <span className="shrink-0 text-muted">{icon}</span>
                <span className="truncate">{label}</span>
              </button>
              <button type="button" aria-label={`Close ${label}`} title="Close (⌘W)" onClick={() => closeTab(tab)}
                className={`mr-1.5 grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted hover:bg-row-hover hover:text-bright focus-visible:opacity-100 ${
                  active ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
                <CloseIcon />
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" aria-label="New terminal" title="New terminal (⌘T)" onClick={() => terminals.open()}
        className="grid w-9 shrink-0 cursor-pointer place-items-center text-muted hover:bg-row-hover hover:text-bright">
        <PlusIcon />
      </button>
    </div>
  );
}
