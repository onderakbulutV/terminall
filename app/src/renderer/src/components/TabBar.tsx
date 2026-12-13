import { STATUS_TONE } from "../dashboard/present";
import { useDashboard } from "../store/dashboard";
import { useTabs } from "../store/tabs";
import { terminals } from "../terminal/sessions";

/** The window's title bar: the dashboard, the terminal tabs and New Terminal. Dragging its empty space moves
 *  the window. */
export function TabBar() {
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const dashboard = useTabs((s) => s.dashboard);
  const select = useTabs((s) => s.select);
  const showDashboard = useTabs((s) => s.showDashboard);
  const rows = useDashboard((s) => s.state?.sessions);

  return (
    <header data-window-bar className="drag flex h-10 shrink-0 items-center gap-1 border-b border-border bg-bar pr-2 pl-20">
      <div role="tablist" aria-label="Views" className="flex min-w-0 items-center gap-1 overflow-x-auto">
        <button
          type="button"
          role="tab"
          aria-selected={dashboard}
          title="Dashboard (⌘0)"
          onClick={showDashboard}
          className={`no-drag flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs ${
            dashboard ? "border-border-focus bg-panel text-bright" : "border-transparent text-muted hover:text-bright"
          }`}
        >
          <DashboardIcon />
          Dashboard
        </button>
        {tabs.map((tab) => {
          const active = !dashboard && tab.id === activeId;
          // a tab running a Claude Code or Codex session is named after it, with its status
          const session = rows?.find((r) => r.live && r.terminal === tab.id);
          const title = session?.name || tab.title || tab.name;
          const tone = session ? STATUS_TONE[session.status] : null;
          return (
            <div
              key={tab.id}
              className={`no-drag group flex h-7 max-w-56 min-w-0 items-center rounded-md border text-xs ${
                active ? "border-border-focus bg-panel text-bright" : "border-transparent text-muted hover:text-bright"
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                title={title}
                onClick={() => select(tab.id)}
                className="flex min-w-0 cursor-pointer items-center gap-1.5 py-1 pr-1 pl-3"
              >
                {tone && <span aria-label={session!.status} className={tone.className}>{tone.dot}</span>}
                <span className="truncate">{title}</span>
              </button>
              <button
                type="button"
                aria-label={`Close ${title}`}
                title="Close (⌘W)"
                onClick={() => terminals.close(tab.id)}
                className="mr-1 grid size-5 cursor-pointer place-items-center rounded text-muted opacity-0 group-hover:opacity-100 hover:bg-row-hover hover:text-bright focus-visible:opacity-100"
              >
                <CloseIcon />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        aria-label="New terminal"
        title="New terminal (⌘T)"
        onClick={() => terminals.open()}
        className="no-drag grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-row-hover hover:text-bright"
      >
        <PlusIcon />
      </button>
    </header>
  );
}

function DashboardIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M2 6h12M6 6v7.5" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}
