import type { ReactNode } from "react";
import { alertLimits } from "../settings/values";
import { toggleFeed } from "../sheets/openViews";
import { useDashboard } from "../store/dashboard";
import { useLayout } from "../store/layout";
import { useSettings } from "../store/settings";
import { useTabs } from "../store/tabs";
import { BASE_FONT_SIZE, rootFontPx, tint } from "../theme/appearance";
import { CommitsPanel } from "./CommitsPanel";
import { DetailsPanel } from "./DetailsPanel";
import { Feed } from "./Feed";
import { FilesPanel } from "./FilesPanel";
import { SessionsTable } from "./SessionsTable";
import { useViewShortcuts } from "./useViewShortcuts";
import { PanelHead } from "./PanelHead";

/** The dashboard: the sessions table, which folds to its header; under it Details | Recently edited files, Live feed |
 *  Recent commits, which take the room the table leaves. Where two don't fit side by side, the four are stacked and
 *  scroll. */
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
  const appearance = settings?.settings.appearance;
  const theme = appearance?.theme ?? "dark";
  const rem = rootFontPx(appearance ?? { font_size: BASE_FONT_SIZE });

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
              hasTab={hasTab} onShowTab={selectTab} hidden={settings?.settings.hidden_columns.sessions ?? []} rem={rem}
              limits={alertLimits(settings)} tint={(color) => tint(color, theme)} />
          </div>
        )}
      </section>
      <div className="@container min-h-0 flex-1 overflow-y-auto">
        <div className="grid auto-rows-[16rem] grid-cols-1 @3xl:h-full @3xl:grid-cols-2 @3xl:grid-rows-2">
          <Quarter side="left"><DetailsPanel details={state.details} now={state.now} home={state.home} limits={alertLimits(settings)} /></Quarter>
          <Quarter side="right"><FilesPanel files={state.files} now={state.now} selected={options.feedFor} /></Quarter>
          <Quarter side="left"><Feed lines={state.feed} all={state.feedAll} now={state.now} onToggle={toggleFeed} /></Quarter>
          <Quarter side="right"><CommitsPanel commits={state.commits} now={state.now} /></Quarter>
        </div>
      </div>
    </div>
  );
}

/** One of the four panels under the table, with the lines between it and its neighbours. */
function Quarter({ side, children }: { side: "left" | "right"; children: ReactNode }) {
  return (
    <div className={`@container flex min-h-0 min-w-0 flex-col border-b border-border *:flex-1 ${side === "left" ? "@3xl:border-r" : ""}`}>
      {children}
    </div>
  );
}
