// How much of each plan's usage windows the agents' background runs have used, as Claude Code (its rate limit
// messages) and Codex (its app-server's rate limit updates) last said. All runs on one account share a window, so
// one store serves every agent: a window that is used up holds their steps until it starts over, and one that is
// nearly used up keeps them from starting work side by side.
import { CODEX_FULL, type CodexWindow } from "@shared/dashboard";
import { windowName } from "../codex/limits";

export type UsageProvider = "claude" | "codex";
export type UsageStatus = "allowed" | "warning" | "rejected";

/** One usage window as a run reported it. */
export interface UsageReport {
  provider: UsageProvider;
  window: string;                 // "five_hour", "seven_day", "primary", …
  usedPercent: number | null;
  resetsAt: number;               // seconds (0 when it wasn't said)
  status: UsageStatus;
}

/** A window that is nearly used up from here on. */
export const NEAR_PERCENT = 80;
/** A window that is used up (the same as Codex's guard on its transcripts). */
export const FULL_PERCENT = CODEX_FULL;

/** Claude's windows that hold every step; one model's weekly window or extra usage running out holds none. */
const HOLDING = new Set(["five_hour", "seven_day"]);

const LABELS: Record<string, string> = {
  five_hour: "5-hour", seven_day: "weekly", seven_day_opus: "weekly Opus", seven_day_sonnet: "weekly Sonnet", overage: "extra usage",
};

/** A window's name in a sentence ("5-hour"). */
export const windowLabel = (window: string): string => LABELS[window] ?? window.replace(/_/g, " ");

/** Seconds from what a CLI sent: seconds, or milliseconds when it is that large. */
export const seconds = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? (value > 1e12 ? Math.round(value / 1000) : Math.round(value)) : 0;

const claudeStatus = (value: unknown): UsageStatus | null =>
  value === "rejected" ? "rejected" : value === "allowed_warning" ? "warning" : value === "allowed" ? "allowed" : null;

/** Whole percent, 100 at most, from the share of a window Claude Code says is used (0 to 1). */
const percent = (share: unknown): number | null =>
  typeof share === "number" && Number.isFinite(share) ? Math.min(100, Math.round(share * 100)) : null;

/** A Claude Code rate limit message's reports (rate_limit_event), one per window it names. The message is about one
 *  window, and newer versions also list how much of each window is used in unifiedWindows. */
export function claudeUsage(info: unknown): UsageReport[] {
  if (typeof info !== "object" || info === null) return [];
  const i = info as Record<string, unknown>;
  const out = new Map<string, UsageReport>();
  const listed = typeof i.unifiedWindows === "object" && i.unifiedWindows !== null ? i.unifiedWindows : {};
  for (const [window, value] of Object.entries(listed)) {
    if (typeof value !== "object" || value === null) continue;
    const w = value as Record<string, unknown>;
    const usedPercent = percent(w.utilization);
    const status = claudeStatus(w.status) ?? (usedPercent === null ? null : "allowed");
    if (status) out.set(window, { provider: "claude", window, usedPercent, resetsAt: seconds(w.resetsAt), status });
  }
  const status = claudeStatus(i.status);
  if (status) {
    const window = typeof i.rateLimitType === "string" ? i.rateLimitType : "five_hour";
    const same = out.get(window);
    out.set(window, { provider: "claude", window, usedPercent: percent(i.utilization) ?? same?.usedPercent ?? null,
      resetsAt: seconds(i.resetsAt) || (same?.resetsAt ?? 0), status });
  }
  return [...out.values()];
}

/** A Codex rate limit update's reports, one per window it names (account/rateLimits/updated). */
export function codexUsage(snapshot: unknown): UsageReport[] {
  if (typeof snapshot !== "object" || snapshot === null) return [];
  const s = snapshot as Record<string, unknown>;
  const out: UsageReport[] = [];
  for (const window of ["primary", "secondary"]) {
    const w = s[window];
    if (typeof w !== "object" || w === null) continue;
    const used = (w as Record<string, unknown>).usedPercent;
    if (typeof used !== "number" || !Number.isFinite(used)) continue;
    const status: UsageStatus = used >= 100 ? "rejected" : used >= NEAR_PERCENT ? "warning" : "allowed";
    const minutes = (w as Record<string, unknown>).windowDurationMins;
    // named by its length, as the dashboard names Codex's windows ("5h", "week"); by its place when it isn't said
    const name = typeof minutes === "number" && minutes > 0 ? windowName(Math.trunc(minutes)) : window;
    out.push({ provider: "codex", window: name, usedPercent: Math.round(used), resetsAt: seconds((w as Record<string, unknown>).resetsAt), status });
  }
  return out;
}

export class PlanUsage {
  private readonly windows = new Map<string, UsageReport & { at: number }>();

  record(report: UsageReport, now: number): void {
    this.windows.set(`${report.provider}:${report.window}`, { ...report, at: now });
  }

  /** The windows still running now, as last reported. */
  current(provider: UsageProvider, now: number): UsageReport[] {
    return [...this.windows.values()].filter((w) => w.provider === provider && (!w.resetsAt || w.resetsAt > now));
  }

  /** The windows that hold a provider's steps now: used up, until they start over. */
  full(provider: UsageProvider, now: number): UsageReport[] {
    return this.current(provider, now).filter((w) => w.resetsAt > now && (provider !== "claude" || HOLDING.has(w.window))
      && (w.status === "rejected" || (w.usedPercent ?? 0) >= FULL_PERCENT));
  }

  /** A provider's window is nearly used up: no work starts side by side on it. */
  near(provider: UsageProvider, now: number): boolean {
    return this.current(provider, now).some((w) => w.status !== "allowed" || (w.usedPercent ?? 0) >= NEAR_PERCENT);
  }
}

/** The used-up windows in the form the agents' guard reads (with the dashboard's Codex windows). */
export function fullWindows(usage: PlanUsage, provider: UsageProvider, now: number): CodexWindow[] {
  return usage.full(provider, now).map((w) => ({ label: windowLabel(w.window), usedPercent: w.usedPercent ?? 100, resetsAt: w.resetsAt }));
}
