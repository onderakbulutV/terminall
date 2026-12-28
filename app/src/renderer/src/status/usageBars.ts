// What the status bar shows for each provider, as plain data (DOM-free, tested in node). Claude Code writes no
// usage percentage to disk, so Claude's bar is the time gone in its estimated 5-hour window, said as such; Codex
// writes its own percentages, so its bars are those.
import type { AgentId } from "@shared/agents";
import { fmtDur, fmtTok } from "@shared/format";
import type { UsageSummary } from "@shared/dashboard";

export interface Bar {
  /** 0 to 1. */
  fill: number;
  /** What the bar measures, shown next to it ("5h", "week"). */
  label: string;
  /** The figure after the bar ("62%", "1h 54m left"). */
  value: string;
  /** A full sentence for the tooltip. */
  title: string;
  /** Near the end: shown as a warning. */
  warn: boolean;
}

export interface ProviderUsage {
  provider: AgentId;
  bars: Bar[];
  /** Short text after the bars ("89.1K out · ≈$2.15"); empty for none. */
  note: string;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const money = (value: number) => `$${value.toFixed(2)}`;

/** Claude: the 5-hour window's time gone (estimated from this Mac's transcripts), and what it used. */
export function claudeUsage(usage: UsageSummary, now: number): ProviderUsage {
  const w = usage.window;
  if (!w) {
    return { provider: "claude", note: "", bars: [{ fill: 0, label: "5h", value: "not open", warn: false,
      title: "Claude's 5-hour window isn't open: the next message starts one." }] };
  }
  const left = Math.max(0, w.end - now);
  const gone = clamp((now - w.start) / (w.end - w.start));
  return {
    provider: "claude",
    note: `${fmtTok(usage.windowOutput)} out · ≈${money(usage.windowCost)}`,
    bars: [{ fill: gone, label: "5h", value: `${fmtDur(left)} left`, warn: gone >= 0.9,
      title: `Claude's 5-hour window (estimated from this Mac's transcripts) resets in ${fmtDur(left)}. `
        + `In it: ${fmtTok(usage.windowOutput)} output tokens, ≈${money(usage.windowCost)} at API prices (no extra charge on a plan).` }],
  };
}

/** Codex: each plan window's share used, as Codex records it. Null when Codex has recorded none. */
export function codexUsage(usage: UsageSummary, now: number): ProviderUsage | null {
  const windows = usage.codexWindows ?? [];
  if (!windows.length) return null;
  return {
    provider: "codex",
    note: "",
    bars: windows.map((w) => {
      const resets = w.resetsAt > now ? ` · resets in ${fmtDur(w.resetsAt - now)}` : "";
      return { fill: clamp(w.usedPercent / 100), label: w.label, value: `${Math.round(w.usedPercent)}%`, warn: w.usedPercent >= 80,
        title: `Codex's ${w.label} limit: ${Math.round(w.usedPercent)}% used${resets}.` };
    }),
  };
}
