import { alertLimits } from "../settings/values";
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

/** The dashboard: usage over the sessions table; under it Details | Recently edited files, Live feed | Recent commits. */
export function DashboardView() {
  useViewShortcuts();
  const state = useDashboard((s) => s.state);
  const options = useDashboard((s) => s.options);
  const showClosed = useDashboard((s) => s.showClosed);
  const focus = useDashboard((s) => s.focus);
  const tabs = useTabs((s) => s.tabs);
  const selectTab = useTabs((s) => s.select);
  const hasTab = (id: string) => tabs.some((t) => t.id === id);
  const settings = useSettings((s) => s.view);
  const theme = settings?.settings.appearance.theme ?? "dark";

  if (!state) return <p className="p-6 text-sm text-muted">Reading your sessions…</p>;
  const selected = state.sessions.find((s) => s.sid === options.feedFor) ?? null;
  const focused = selected?.name ?? null;

  return (
    <div className="flex h-full flex-col">
      <UsageBar usage={state.usage} now={state.now} />
      <section aria-label="Sessions" className="flex max-h-[50%] min-h-40 shrink-0 flex-col border-b border-border">
        <header className="flex shrink-0 items-center justify-between border-b border-border px-3 py-1.5 text-xs">
          <span className="font-medium text-bright">Sessions</span>
          <label className="flex cursor-pointer items-center gap-1.5 text-muted hover:text-bright">
            <input type="checkbox" className="cursor-pointer accent-accent" checked={options.includeClosed}
              onChange={(e) => showClosed(e.target.checked)} />
            Closed too
          </label>
        </header>
        <div className="min-h-0 flex-1 overflow-auto">
          <SessionsTable rows={state.sessions} now={state.now} selected={options.feedFor} onSelect={focus}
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
          <Feed lines={state.feed} filtered={focused} onClear={() => focus(null)} />
        </div>
        <CommitsPanel commits={state.commits} now={state.now} />
      </div>
    </div>
  );
}
