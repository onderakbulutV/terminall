import { useEffect } from "react";
import { alertLimits } from "../settings/values";
import { toggleAttention, toggleFeed } from "../sheets/openViews";
import { useComposer } from "../store/composer";
import { useDashboard } from "../store/dashboard";
import { useSettings } from "../store/settings";
import { useTabs } from "../store/tabs";
import { tint } from "../theme/appearance";
import { CommitsPanel } from "./CommitsPanel";
import { DetailsPanel } from "./DetailsPanel";
import { Feed } from "./Feed";
import { FilesPanel } from "./FilesPanel";
import { MessageField } from "./MessageField";
import { SessionsTable } from "./SessionsTable";
import { UsageBar } from "./UsageBar";
import { useViewShortcuts } from "./useViewShortcuts";
import { attentionTitle, selectionAfterFilter, shownSessions } from "./attention";

/** The dashboard: usage over the sessions table; under it Details | Recently edited files, Live feed | Recent commits. */
export function DashboardView() {
  useViewShortcuts();
  const state = useDashboard((s) => s.state);
  const options = useDashboard((s) => s.options);
  const showClosed = useDashboard((s) => s.showClosed);
  const focus = useDashboard((s) => s.focus);
  const select = useDashboard((s) => s.select);
  const attention = useDashboard((s) => s.attention);
  const typedFor = useComposer((s) => s.typedFor);
  const tabs = useTabs((s) => s.tabs);
  const selectTab = useTabs((s) => s.select);
  const hasTab = (id: string) => tabs.some((t) => t.id === id);
  const settings = useSettings((s) => s.view);
  const theme = settings?.settings.appearance.theme ?? "dark";

  const table = state ? shownSessions(state.sessions, attention, state.attention, typedFor) : null;
  // the filter hid the selected row: the first row it shows is selected instead
  const reselect = attention && table ? selectionAfterFilter(table.rows, options.feedFor) : undefined;
  useEffect(() => {
    if (reselect !== undefined) select(reselect);
  }, [reselect, select]);

  if (!state || !table) return <p className="p-6 text-sm text-muted">Reading your sessions…</p>;
  const selected = table.rows.find((s) => s.sid === options.feedFor) ?? null;

  return (
    <div className="flex h-full flex-col">
      <UsageBar usage={state.usage} now={state.now} />
      <section aria-label="Sessions" className="flex max-h-[50%] min-h-40 shrink-0 flex-col border-b border-border">
        <header className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5 text-xs">
          <span className="font-medium text-bright">{table.title}</span>
          <span className="flex items-center gap-3">
            <button type="button" onClick={toggleAttention} aria-pressed={attention} aria-label="Needs attention"
              title={attentionTitle(attention, state.attention)}
              className={`cursor-pointer rounded border px-1.5 py-0.5 ${attention ? "border-warn bg-accent/15 text-bright"
                : state.attention ? "border-warn text-warn" : "border-border text-muted hover:text-bright"}`}>
              ◆{state.attention ? ` ${state.attention}` : ""}
            </button>
            <label className="flex cursor-pointer items-center gap-1.5 text-muted hover:text-bright">
              <input type="checkbox" className="cursor-pointer accent-accent" checked={options.includeClosed}
                onChange={(e) => showClosed(e.target.checked)} />
              Closed too
            </label>
          </span>
        </header>
        <div className="min-h-0 flex-1 overflow-auto">
          <SessionsTable rows={table.rows} empty={table.empty} now={state.now} selected={options.feedFor} onSelect={focus}
            hasTab={hasTab} onShowTab={selectTab} hidden={settings?.settings.hidden_columns.sessions ?? []}
            limits={alertLimits(settings)} tint={(color) => tint(color, theme)} />
        </div>
        <MessageField target={selected} />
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
