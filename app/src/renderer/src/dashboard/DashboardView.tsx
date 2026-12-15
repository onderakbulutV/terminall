import { alertLimits } from "../settings/values";
import { toggleFeed } from "../sheets/openViews";
import { useDashboard } from "../store/dashboard";
import { useLayout } from "../store/layout";
import { useSettings } from "../store/settings";
import { useTabs } from "../store/tabs";
import { tint } from "../theme/appearance";
import { CommitsPanel } from "./CommitsPanel";
import { DetailsPanel } from "./DetailsPanel";
import { Feed } from "./Feed";
import { FilesPanel } from "./FilesPanel";
import { SessionsTable } from "./SessionsTable";
import { useViewShortcuts } from "./useViewShortcuts";
import { PanelHead } from "./PanelHead";

/** The dashboard: the sessions table, which folds to its header; under it Details | Recently edited files, Live feed |
 *  Recent commits, which take the room the table leaves. */
export function DashboardView() {
  useViewShortcuts();
  const state = useDashboard((s) => s.state);
  const options = useDashboard((s) => s.options);
  const showClosed = useDashboard((s) => s.showClosed);
  const focus = useDashboard((s) => s.focus);
  const open = useLayout((s) => s.sessionsOpen);
  const toggleOpen = useLayout((s) => s.toggleSessions);
  const tabs = useTabs((s) => s.tabs);
  const selectTab = useTabs((s) => s.select);
  const hasTab = (id: string) => tabs.some((t) => t.id === id);
  const settings = useSettings((s) => s.view);
  const theme = settings?.settings.appearance.theme ?? "dark";

  if (!state) return <p className="p-6 text-body text-muted">Reading your sessions…</p>;

  return (
    <div className="flex h-full flex-col">
      <section aria-label="Sessions" className={`flex shrink-0 flex-col border-b border-border ${open ? "max-h-[50%] min-h-40" : ""}`}>
        <PanelHead title="Sessions" extra={<span className="tabular-nums">{state.sessions.length}</span>} divider={open}
          fold={{ open, toggle: toggleOpen, controls: "overview-sessions", label: open ? "Fold the sessions table" : "Open the sessions table" }}
          actions={open && (
            <label className="flex cursor-pointer items-center gap-1.5 px-2 text-body text-muted hover:text-bright">
              <input type="checkbox" className="cursor-pointer accent-accent" checked={options.includeClosed}
                onChange={(e) => showClosed(e.target.checked)} />
              Closed too
            </label>
          )} />
        {open && (
          <div id="overview-sessions" className="min-h-0 flex-1 overflow-auto">
            <SessionsTable rows={state.sessions} empty="" now={state.now} selected={options.feedFor} onSelect={focus}
              hasTab={hasTab} onShowTab={selectTab} hidden={settings?.settings.hidden_columns.sessions ?? []}
              limits={alertLimits(settings)} tint={(color) => tint(color, theme)} />
          </div>
        )}
      </section>
      <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2">
        <div className="flex min-h-0 flex-col border-r border-b border-border">
          <DetailsPanel details={state.details} now={state.now} home={state.home} limits={alertLimits(settings)} />
        </div>
        <div className="flex min-h-0 flex-col border-b border-border">
          <FilesPanel files={state.files} now={state.now} selected={options.feedFor} />
        </div>
        <div className="flex min-h-0 flex-col border-r border-border">
          <Feed lines={state.feed} all={state.feedAll} now={state.now} onToggle={toggleFeed} />
        </div>
        <CommitsPanel commits={state.commits} now={state.now} />
      </div>
    </div>
  );
}
