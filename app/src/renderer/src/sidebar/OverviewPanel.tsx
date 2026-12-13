import type { SessionRow } from "@shared/dashboard";
import { STATUS_TONE } from "../dashboard/present";
import { showSession } from "../dashboard/showSession";
import { OpenIcon, StatusIcon } from "../components/icons";
import { AgentMark } from "../components/ProviderMark";
import { useDashboard } from "../store/dashboard";
import { activeTab, useTabs } from "../store/tabs";
import { PanelAction, PanelHeader } from "./PanelHeader";

/** Every open Claude Code and Codex session on this Mac, wherever it runs: those waiting for you first. A click shows
 *  it; the full overview (tables, feed, commits) opens as a tab. */
export function OverviewPanel() {
  const rows = useDashboard((s) => s.state?.sessions);
  const shown = useTabs((s) => activeTab(s));
  const live = (rows ?? []).filter((r) => r.live);
  const waiting = live.filter((r) => r.status === "input?" || r.stuck);
  const others = live.filter((r) => !waiting.includes(r));
  const isShown = (r: SessionRow) => Boolean(shown && (shown.id === r.terminal || shown.sid === r.sid));

  return (
    <>
      <PanelHeader title="Overview">
        <PanelAction label="Open the full overview (⌘0)" onClick={() => useTabs.getState().showOverview()}><OpenIcon className="size-4" /></PanelAction>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {!rows && <p className="px-2 text-body text-muted">Reading your sessions…</p>}
        {rows && !live.length && <p className="px-2 text-body text-muted">No Claude Code or Codex session is open.</p>}
        {waiting.length > 0 && <Section title="Waiting for you" rows={waiting} isShown={isShown} />}
        {others.length > 0 && <Section title={waiting.length ? "Others" : "Open sessions"} rows={others} isShown={isShown} />}
      </div>
    </>
  );
}

function Section({ title, rows, isShown }: { title: string; rows: SessionRow[]; isShown(r: SessionRow): boolean }) {
  return (
    <section className="mb-2">
      <p className="px-1.5 pt-1.5 pb-1 text-body font-semibold text-muted">{title}</p>
      {rows.map((r) => (
        <button key={r.sid} type="button" onClick={() => showSession(r)} title={r.doing || r.name}
          className={`flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-title ${
            isShown(r) ? "bg-accent/15 text-bright" : "text-text hover:bg-row-hover"}`}>
          <AgentMark agent={r.agent} className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{r.name}</span>
            <span className={`block truncate text-body ${r.stuck ? "text-warn" : "text-muted"}`}>
              {r.project ? `${r.project} · ` : ""}{r.doing}
            </span>
          </span>
          <span title={r.status} className={`shrink-0 ${STATUS_TONE[r.status].className}`}><StatusIcon status={r.status} className={r.status === "working" || r.status === "input?" ? "size-4" : "size-3"} /></span>
        </button>
      ))}
    </section>
  );
}
