// Codex's usage limits (your Codex plan's 5-hour and weekly windows), as a rollout writes them down.
import { isObject, num, str } from "../json";

export interface RateLimit {
  usedPercent: number;
  windowMinutes: number;
  resetsAt: number;          // seconds since the epoch; 0 when unknown
}

/** The latest limits one rollout reported. */
export interface CodexLimits {
  primary: RateLimit | null;
  secondary: RateLimit | null;
  plan: string;
  ts: number;                // when Codex wrote them down
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** One limit from a token_count's rate_limits; null when it has no usage figure. */
export function rateLimit(value: unknown): RateLimit | null {
  if (!isObject(value) || typeof value.used_percent !== "number") return null;
  return { usedPercent: value.used_percent, windowMinutes: Math.trunc(num(value.window_minutes)), resetsAt: num(value.resets_at) };
}

/** The limits in a token_count's rate_limits; null when neither window is there. */
export function readLimits(value: unknown, ts: number): CodexLimits | null {
  const rl = isObject(value) ? value : {};
  const primary = rateLimit(rl.primary);
  const secondary = rateLimit(rl.secondary);
  return primary || secondary ? { primary, secondary, plan: str(rl.plan_type), ts } : null;
}

/** The newest of several rollouts' limits; null when there are none. */
export function newestLimits(all: (CodexLimits | null)[]): CodexLimits | null {
  let newest: CodexLimits | null = null;
  for (const limits of all) if (limits && (!newest || limits.ts > newest.ts)) newest = limits;
  return newest;
}

/** "5h 12% (resets 15:20) · week 3% (resets Wed 09:00)". A window that has reset since Codex last wrote it
 *  down is left out. */
export function limitsSummary(limits: CodexLimits | null, now: number, resets = true): string {
  const parts: string[] = [];
  for (const rl of [limits?.primary, limits?.secondary]) {
    if (!rl || (rl.resetsAt && rl.resetsAt <= now)) continue;
    let text = `${windowName(rl.windowMinutes)} ${percent(rl.usedPercent)}%`;
    if (resets && rl.resetsAt > now) text += ` (resets ${resetTime(rl.resetsAt, now)})`;
    parts.push(text);
  }
  return parts.join(" · ");
}

/** The windows that haven't reset since Codex wrote them down, for the status bar. */
export function limitWindows(limits: CodexLimits | null, now: number): { label: string; usedPercent: number; resetsAt: number }[] {
  return [limits?.primary, limits?.secondary]
    .filter((rl): rl is RateLimit => Boolean(rl) && !(rl!.resetsAt && rl!.resetsAt <= now))
    .map((rl) => ({ label: windowName(rl.windowMinutes), usedPercent: rl.usedPercent, resetsAt: rl.resetsAt }));
}

/** A window's name from its length: "5h", "week", or its minutes ("90m"). */
export function windowName(minutes: number): string {
  if (minutes === 300) return "5h";
  if (minutes === 10080) return "week";
  return `${minutes}m`;
}

/** As Python's "{:g}": 12.0 -> "12", 3.5 -> "3.5". */
function percent(value: number): string {
  return String(Number(value.toPrecision(6)));
}

/** "15:20" within 20 hours, else "Wed 09:00", in local time. */
function resetTime(ts: number, now: number): string {
  const d = new Date(ts * 1000);
  const clock = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return ts - now < 20 * 3600 ? clock : `${WEEKDAYS[d.getDay()]} ${clock}`;
}
