// Keeps everything the dashboard shows current: one refresh reads the sessions (only what their transcripts
// gained since the last one), estimates the 5-hour window, notes status changes and checks the file format.
import { currentWindow, type UsageWindow } from "./claude/usage";
import { FormatWatch, formatIssues } from "./claude/formatCheck";
import type { ClaudeSessions } from "./claude/sessions";
import { STATUS_ORDER, type Session } from "./claude/session";
import type { CoreSettings } from "./settings";
import { StatusFeed } from "./statusFeed";

const FORMAT_GRACE = 60; // seconds a format problem must last before the dashboard warns

export class Dashboard {
  sessions: Session[] = [];
  usageWindow: UsageWindow | null = null;
  formatIssues: string[] = [];
  claudeVersion = "";
  readonly feed = new StatusFeed();
  private readonly formatWatch = new FormatWatch(FORMAT_GRACE);

  constructor(
    private readonly claude: ClaudeSessions,
    private readonly settings: CoreSettings,
  ) {}

  refresh(now: number): void {
    const scan = this.claude.scan(now);
    this.sessions = scan.sessions;
    const replies = scan.sessions
      .filter((s) => s.agent === "claude")      // the window is Claude's plan
      .flatMap((s) => s.transcripts.flatMap((t) => [...t.msgs.values()].map((m) => m.ts)));
    this.usageWindow = currentWindow(replies, now, this.settings.usageWindow);
    this.feed.track(scan.sessions, now);
    this.formatIssues = this.formatWatch.update(formatIssues(scan.records, scan.malformed, scan.sessions), now);
    this.claudeVersion = String(scan.records.find((r) => r.version)?.version ?? "");
  }

  /** Sessions by status (working first), then by latest activity; the closed ones only when asked. */
  ordered(includeClosed: boolean, now: number): Session[] {
    return this.sessions
      .filter((s) => includeClosed || s.live)
      .map((s) => ({ s, order: STATUS_ORDER[s.activity(now).status] }))
      .sort((a, b) => a.order - b.order || b.s.lastTs - a.s.lastTs)
      .map(({ s }) => s);
  }

  /** The start of the current 5-hour window, or null when none is open. */
  windowStart(now: number): number | null {
    const w = this.usageWindow;
    return w && now < w.end ? w.start : null;
  }

  /** Claude's cost and output tokens since `since` (the window and today are Claude's). */
  totalsSince(since: number): { cost: number; output: number } {
    let cost = 0, output = 0;
    for (const s of this.sessions) {
      if (s.agent !== "claude") continue;
      const t = s.totals(since);
      cost += t.cost;
      output += t.output;
    }
    return { cost, output };
  }
}
