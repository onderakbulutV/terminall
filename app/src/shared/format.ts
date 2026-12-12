// Small, pure helpers that turn numbers, paths and timestamps into short display text.
// Times are in seconds since the epoch, as in the transcripts' own arithmetic.

/** Seconds since the epoch of an ISO timestamp ("2026-12-13T10:00:00Z"); 0 when there is none. */
export function parseTs(value: unknown): number {
  if (!value) return 0;
  const ms = Date.parse(String(value));
  return Number.isNaN(ms) ? 0 : ms / 1000;
}

/** "30s", "5m", "2h 10m", "3d": how long ago `ts` was; "-" when it is unknown. */
export function ago(ts: number, now: number): string {
  if (!ts) return "-";
  const d = Math.max(0, Math.floor(now - ts));
  if (d < 60) return `${d}s`;
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ${Math.floor((d % 3600) / 60)}m`;
  return `${Math.floor(d / 86400)}d`;
}

/** "12s", "3m 5s" (under ten minutes), "42m", "7h 42m". */
export function fmtDur(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return s < 600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/** A path relative to `base` when inside it, else with the home folder as "~". */
export function shortPath(path: string, home: string, base?: string): string {
  if (!path) return "";
  if (base) {
    const root = base.replace(/\/+$/, "");
    if (path.startsWith(root + "/")) return path.slice(root.length + 1);
  }
  if (home && path.startsWith(home)) return "~" + path.slice(home.length);
  return path;
}

const oneDecimal = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  roundingMode: "halfEven",
  useGrouping: false,
});

/** "950", "12.3K", "1.7M", "2.1B". */
export function fmtTok(n: number): string {
  if (n >= 1e9) return `${oneDecimal.format(n / 1e9)}B`;
  if (n >= 1e6) return `${oneDecimal.format(n / 1e6)}M`;
  if (n >= 1e3) return `${oneDecimal.format(n / 1e3)}K`;
  return String(n);
}

/** The text on one line, its whitespace squeezed, cut to `n` characters with "…". */
export function oneLine(value: unknown, n = 90): string {
  const chars = [...String(value ?? "").split(/\s+/).filter(Boolean).join(" ")];
  return chars.length <= n ? chars.join("") : chars.slice(0, n - 1).join("") + "…";
}

/** At most `n` characters: the start (or, with `tail`, the end) of the text, marked when cut. */
export function clip(text: string, n: number, tail = false): string {
  const chars = [...(text ?? "")];
  if (chars.length <= n) return chars.join("");
  return tail ? "…" + chars.slice(-(n - 1)).join("") : chars.slice(0, n - 1).join("") + "…";
}

/** Rounds to a whole number, halves to the even one (as Python's round()). */
export function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : r;
}

/** Midnight today, local time, in seconds. */
export function todayStart(now: number): number {
  const d = new Date(now * 1000);
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000;
}

/** Counts timestamps from the last `span` seconds into `n` buckets, oldest first. */
export function sparkCounts(times: Iterable<number>, now: number, n = 12, span = 1800): number[] {
  const buckets = new Array<number>(n).fill(0);
  const start = now - span;
  for (const ts of times) {
    if (ts >= start) buckets[Math.min(n - 1, Math.floor(((ts - start) / span) * n))] += 1;
  }
  return buckets;
}
