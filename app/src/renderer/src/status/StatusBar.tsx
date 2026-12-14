import { AgentMark } from "../components/ProviderMark";
import { WarningIcon } from "../components/icons";
import { AgentBarItem } from "../sheets/agent/AgentBarItem";
import { BranchStatus } from "../git/BranchStatus";
import { useDashboard } from "../store/dashboard";
import { claudeUsage, codexUsage, type Bar, type ProviderUsage } from "./usageBars";

/** The thin bar along the bottom: the branch and what is open on the left; each provider's usage, as a mark with
 *  small bars, on the right. */
export function StatusBar() {
  const state = useDashboard((s) => s.state);
  const usage = state?.usage;
  const providers = usage ? [claudeUsage(usage, state.now), codexUsage(usage, state.now)].filter((p): p is ProviderUsage => p !== null) : [];

  return (
    <footer className="flex h-6 shrink-0 items-center gap-3 border-t border-border bg-bar px-3 text-[11px] text-muted">
      <BranchStatus />
      {usage && (
        <span title="Open sessions, and how many are working">
          {usage.open} open{usage.working ? <span className="text-ok"> · {usage.working} working</span> : null}
        </span>
      )}
      <AgentBarItem />
      {usage?.warning && (
        <span className="flex min-w-0 items-center gap-1 text-warn" title={usage.warning}>
          <WarningIcon className="size-3 shrink-0" /><span className="truncate">{usage.warning}</span>
        </span>
      )}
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
