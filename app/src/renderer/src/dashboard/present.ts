// How the dashboard's numbers and states read on screen (DOM-free, so it can be tested in node).
import type { SessionStatus } from "@shared/dashboard";

const money = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "$1,234.50"; "-" for nothing. */
export const dollars = (value: number) => (value ? `$${money.format(value)}` : "-");

/** "14:05" in local time. */
export const clock = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** "14:05:09" in local time. */
export const clockSeconds = (ts: number) =>
  new Date(ts * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** The model's name without the "claude-" prefix. */
export const modelName = (model: string) => (model || "-").replace(/^claude-/, "");

export interface Tone {
  dot: string;          // the status mark
  className: string;    // its colour
}

export const STATUS_TONE: Record<SessionStatus, Tone> = {
  working: { dot: "●", className: "text-ok font-semibold" },
  "input?": { dot: "◆", className: "text-warn font-semibold" },
  idle: { dot: "○", className: "text-muted" },
  closed: { dot: "·", className: "text-faint" },
};

/** The context column's colour: yellow from `limits.warn` percent, red from `limits.alert` (Settings › Alerts). */
export function contextTone(percent: number | null, limits = { warn: 70, alert: 85 }): string {
  if (percent === null) return "text-faint";
  if (percent >= limits.alert) return "text-err font-semibold";
  if (percent >= limits.warn) return "text-warn font-semibold";
  return "text-muted";
}

/** Each bucket's height from 0 to 1 against the busiest one. */
export function sparkHeights(counts: number[]): number[] {
  const top = Math.max(1, ...counts);
  return counts.map((c) => c / top);
}
