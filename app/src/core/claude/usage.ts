// The plan's 5-hour usage window, estimated from local transcripts. Claude Code doesn't write the real window
// or its reset time to disk, so this rebuilds it the way the plan counts: a window opens with the first
// message after the previous one ended (rounded down to the hour, local time) and lasts five hours. Usage from
// claude.ai or other machines isn't in the transcripts, so the real window can be earlier and fuller.

/** The start of `ts`'s hour, local time (half-hour time zones included), in seconds. */
export function floorHour(ts: number): number {
  const d = new Date(ts * 1000);
  d.setMinutes(0, 0, 0);
  return d.getTime() / 1000;
}

export interface UsageWindow {
  start: number;
  end: number;
}

/** The window `now` falls in, or null when none is open (the next message opens one). */
export function currentWindow(timestamps: Iterable<number>, now: number, length: number): UsageWindow | null {
  let start: number | null = null;
  const sorted = [...timestamps].filter((t) => t && t <= now).sort((a, b) => a - b);
  for (const ts of sorted) {
    if (start === null || ts >= start + length) start = floorHour(ts);
  }
  if (start === null || now >= start + length) return null;
  return { start, end: start + length };
}
