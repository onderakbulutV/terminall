import { AgentMark } from "../components/ProviderMark";
import { AgentBarItem } from "../sheets/agent/AgentBarItem";
import { SidebarIcon } from "../components/icons";
import { useDashboard } from "../store/dashboard";
import { useLayout } from "../store/layout";
import { claudeUsage, codexUsage, type Bar, type ProviderUsage } from "./usageBars";

/** The thin bar along the bottom: the sidebar switch and what is open on the left; each provider's usage, as a
 *  mark with small bars, on the right. */
export function StatusBar() {
  const state = useDashboard((s) => s.state);
  const toggleSidebar = useLayout((s) => s.toggleSidebar);
  const usage = state?.usage;
  const providers = usage ? [claudeUsage(usage, state.now), codexUsage(usage, state.now)].filter((p): p is ProviderUsage => p !== null) : [];

  return (
    <footer className="flex h-6 shrink-0 items-center gap-3 border-t border-border bg-bar px-2 text-[11px] text-muted">
      <button type="button" onClick={toggleSidebar} aria-label="Show or hide the sidebar" title="Show or hide the sidebar (⌘B)"
        className="grid size-5 cursor-pointer place-items-center rounded hover:bg-row-hover hover:text-bright">
        <SidebarIcon className="size-3.5" />
      </button>
      {usage && (
        <span title="Open sessions, and how many are working">
          {usage.open} open{usage.working ? <span className="text-ok"> · {usage.working} working</span> : null}
        </span>
      )}
      <AgentBarItem />
      {usage?.warning && <span className="min-w-0 truncate text-warn" title={usage.warning}>⚠ {usage.warning}</span>}
      <span className="flex-1" />
      {providers.map((p) => <Provider key={p.provider} usage={p} />)}
    </footer>
  );
}

function Provider({ usage }: { usage: ProviderUsage }) {
  return (
    <span className="flex items-center gap-2">
      <AgentMark agent={usage.provider} className="size-3" />
      {usage.bars.map((bar) => <Meter key={bar.label} bar={bar} />)}
      {usage.note && <span className="text-faint">{usage.note}</span>}
    </span>
  );
}

function Meter({ bar }: { bar: Bar }) {
  return (
    <span className="flex items-center gap-1.5" title={bar.title}>
      <span className="text-faint">{bar.label}</span>
      <span className="h-1 w-14 overflow-hidden rounded-full bg-border" role="meter" aria-valuemin={0} aria-valuemax={1}
        aria-valuenow={bar.fill} aria-label={bar.title}>
        <span className={`block h-full rounded-full ${bar.warn ? "bg-warn" : "bg-accent"}`} style={{ width: `${bar.fill * 100}%` }} />
      </span>
      <span className={bar.warn ? "text-warn" : "text-text"}>{bar.value}</span>
    </span>
  );
}
