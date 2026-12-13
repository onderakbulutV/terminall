import { fmtDur, fmtTok } from "@shared/format";
import type { UsageSummary } from "@shared/dashboard";
import { AgentBarItem } from "../sheets/agent/AgentBarItem";
import { clock, dollars } from "./present";

const NOTE = "$ values are API-equivalent estimates — no extra charge on a Max plan. The 5h window is estimated from "
  + "this Mac's Claude Code transcripts; when it isn't open, the next message starts one.";

/** The line over the table: open and working sessions, the 5-hour window and today. */
export function UsageBar({ usage, now }: { usage: UsageSummary; now: number }) {
  const { window } = usage;
  return (
    <div className="shrink-0 border-b border-border">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5 font-mono text-xs" title={NOTE}>
        <span>
          <b className="text-bright">{usage.open} open</b>
          <span className="text-faint"> · </span>
          <b className={usage.working ? "text-ok" : "text-muted"}>{usage.working} working</b>
        </span>
        {window ? (
          <span>
            <span className="text-muted">5h </span>
            <span className="text-text">≈{clock(window.start)}–{clock(window.end)}</span>
            <span className="text-muted"> · resets </span>
            <b className="text-accent">{fmtDur(window.end - now)}</b>
            <b className="text-blue"> {fmtTok(usage.windowOutput)} out</b>
            <span className="text-warn"> ≈{dollars(usage.windowCost)}</span>
          </span>
        ) : (
          <span>
            <span className="text-muted">5h window </span>
            <span className="text-faint">not open</span>
          </span>
        )}
        <span>
          <span className="text-muted">Today </span>
          <b className="text-blue">{fmtTok(usage.todayOutput)} out</b>
          <span className="text-warn"> ≈{dollars(usage.todayCost)}</span>
        </span>
        {usage.codexLimits && (
          <span>
            <span className="text-muted">Codex </span>
            <span className="text-ok">{usage.codexLimits}</span>
          </span>
        )}
        <AgentBarItem />
      </div>
      {usage.warning && <p className="bg-warn/10 px-4 py-1.5 text-xs text-warn">{usage.warning}</p>}
    </div>
  );
}
