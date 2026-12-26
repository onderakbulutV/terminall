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
import { groupShown } from "./columns";
import { groupSessions } from "./sessionGroups";
import { SessionsTable } from "./SessionsTable";
import { useViewShortcuts } from "./useViewShortcuts";
import { PanelHead } from "./PanelHead";
import { ViewMenu } from "./ViewMenu";

/** The dashboard: the sessions table, which folds to its header; under it Details beside Recently edited files and
 *  Recent commits, with the Live feed under Details when the View menu shows it. Where two don't fit side by side, the
 *  panels are stacked and scroll. */
export function DashboardView() {
  useViewShortcuts();
  const state = useDashboard((s) => s.state);
  const options = useDashboard((s) => s.options);
  const focus = useDashboard((s) => s.focus);
  const { sessionsOpen: open, idleOpen, feedShown, flip } = useLayout();
  const tabs = useTabs((s) => s.tabs);
  const selectTab = useTabs((s) => s.select);
  const hasTab = (id: string) => tabs.some((t) => t.id === id);
  const settings = useSettings((s) => s.view);
  const hidden = settings?.settings.hidden_columns.sessions ?? [];
  const appearance = settings?.settings.appearance;
  const theme = appearance?.theme ?? "dark";
  const rem = rootFontPx(appearance ?? { font_size: BASE_FONT_SIZE });

  if (!state) return <p className="p-6 text-body text-muted">Reading your sessions…</p>;

  return (
    <div className="flex h-full flex-col">
      <section aria-label="Sessions" className={`flex shrink-0 flex-col border-b border-border ${open ? "max-h-[50%] min-h-40" : ""}`}>
        <PanelHead title="Sessions" extra={<span className="tabular-nums">{state.sessions.filter((r) => r.live).length}</span>} divider={open}
          fold={{ open, toggle: () => flip("sessionsOpen"), controls: "overview-sessions", label: open ? "Fold the sessions table" : "Open the sessions table" }}
          actions={<ViewMenu />} />
        {open && (
          <div id="overview-sessions" className="min-h-0 flex-1 overflow-auto">
            <SessionsTable groups={groupSessions(state.sessions, options.feedFor)} idleOpen={idleOpen} onToggleIdle={() => flip("idleOpen")}
              now={state.now} selected={options.feedFor} onSelect={focus} hasTab={hasTab} onShowTab={selectTab} hidden={hidden} rem={rem}
              limits={alertLimits(settings)} tint={(color) => tint(color, theme)} />
          </div>
        )}
      </section>
      <div className="@container min-h-0 flex-1 overflow-y-auto">
        <div className="grid auto-rows-[16rem] grid-cols-1 @3xl:h-full @3xl:grid-cols-2 @3xl:grid-rows-2">
          <Area side="left" tall={!feedShown}>
            <DetailsPanel details={state.details} now={state.now} home={state.home} limits={alertLimits(settings)}
              cost={groupShown(hidden, "cost")} tokens={groupShown(hidden, "tokens")} />
          </Area>
          <Area side="right"><FilesPanel files={state.files} now={state.now} selected={options.feedFor} /></Area>
          {feedShown && <Area side="left"><Feed lines={state.feed} all={state.feedAll} now={state.now} onToggle={toggleFeed} /></Area>}
          <Area side="right"><CommitsPanel commits={state.commits} now={state.now} /></Area>
        </div>
      </div>
    </div>
  );
}

/** A panel under the table, with the lines between it and its neighbours; a `tall` one has its side to itself. */
function Area({ side, tall = false, children }: { side: "left" | "right"; tall?: boolean; children: ReactNode }) {
  return (
    <div className={`@container flex min-h-0 min-w-0 flex-col border-b border-border *:flex-1 ${side === "left" ? "@3xl:border-r" : ""} ${tall ? "@3xl:row-span-2" : ""}`}>
      {children}
    </div>
  );
}
