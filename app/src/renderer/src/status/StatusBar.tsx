import { AgentMark } from "../components/ProviderMark";
import { WarningIcon } from "../components/icons";
import { AgentBarItem } from "../sheets/agent/AgentBarItem";
import { BranchStatus } from "../git/BranchStatus";
import { useDashboard } from "../store/dashboard";
import { UpdateItem } from "../updates/UpdateItem";
import { claudeUsage, codexUsage, type Bar, type ProviderUsage } from "./usageBars";

/** The thin bar along the bottom: the branch and the agents' work on the left; each provider's usage, as a mark with
 *  small bars, on the right (what it adds to them only in a wide window). How many sessions are open is in the sidebar's Overview. */
export function StatusBar() {
  const state = useDashboard((s) => s.state);
  const usage = state?.usage;
  const providers = usage ? [claudeUsage(usage, state.now), codexUsage(usage, state.now)].filter((p): p is ProviderUsage => p !== null) : [];

  return (
    <footer className="@container flex h-7 shrink-0 items-center gap-3 border-t border-border bg-bar px-3 text-body text-muted">
      <BranchStatus />
      <AgentBarItem />
      {usage?.warning && (
        <span className="flex min-w-0 items-center gap-1 text-warn" title={usage.warning}>
          <WarningIcon className="size-3.5 shrink-0" /><span className="truncate">{usage.warning}</span>
        </span>
      )}
      <span className="flex-1" />
      <UpdateItem />
      {providers.map((p) => <Provider key={p.provider} usage={p} />)}
    </footer>
  );
}

function Provider({ usage }: { usage: ProviderUsage }) {
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <AgentMark agent={usage.provider} className="size-3.5" />
      {usage.bars.map((bar) => <Meter key={bar.label} bar={bar} />)}
      {usage.note && <span className="hidden text-faint @4xl:inline">{usage.note}</span>}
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
