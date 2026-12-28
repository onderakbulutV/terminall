// Keeps everything the dashboard shows current: one refresh reads the sessions (only what their transcripts
// gained since the last one), estimates the 5-hour window, notes status changes and checks the file format.
import { currentWindow, type UsageWindow } from "./claude/usage";
import { FormatWatch, formatIssues } from "./claude/formatCheck";
import type { ClaudeSessions } from "./claude/sessions";
import type { CodexSessions } from "./codex/sessions";
import type { CodexLimits } from "./codex/limits";
import type { Owner } from "./codex/owners";
import { STATUS_ORDER, type Session } from "./claude/session";
import type { SessionReader } from "./sessionReader";
import type { CoreSettings } from "./settings";
import { StatusFeed, type SentKind } from "./statusFeed";

const FORMAT_GRACE = 60; // seconds a format problem must last before the dashboard warns

export class Dashboard {
  sessions: Session[] = [];
  usageWindow: UsageWindow | null = null;
  formatIssues: string[] = [];
  /** What looks wrong in the files as of the last refresh, before it has lasted (a one-off read can't wait). */
  formatIssuesNow: string[] = [];
  claudeVersion = "";
  codexLimits: CodexLimits | null = null;
  /** sid -> who a row's tags belong to (Claude Code's belong to their session). */
  owners = new Map<string, Owner>();
  /** A window's own tag owner -> its session's, for windows whose session became known for sure. */
  adoptions = new Map<string, string>();
  readonly feed = new StatusFeed();
  /** Sessions left out of the dashboard: the agents' own drafts (by their folder). */
  hide: (cwd: string) => boolean = () => false;
  private readonly formatWatch = new FormatWatch(FORMAT_GRACE);

  constructor(
    private readonly claude: ClaudeSessions,
    private readonly settings: CoreSettings,
    /** Codex's sessions too; null leaves Codex out. */
    private readonly codex: CodexSessions | null = null,
    /** The other agents'. */
    private readonly others: readonly SessionReader[] = [],
  ) {}

  refresh(now: number): void {
    const scan = this.claude.scan(now);
    const codex = this.codex?.scan(now);
    const others = this.others.map((r) => r.scan(now));
    this.sessions = [...scan.sessions, ...(codex?.sessions ?? []), ...others.flatMap((o) => o.sessions)].filter((s) => !this.hide(s.cwd));
    this.codexLimits = codex?.limits ?? null;
    const owned = [...(codex ? [codex] : []), ...others];
    this.owners = new Map(owned.flatMap((o) => [...o.owners]));
    this.adoptions = new Map(owned.flatMap((o) => [...(o.adoptions ?? [])]));
    const replies = scan.sessions
      .filter((s) => s.agent === "claude")      // the window is Claude's plan
      .flatMap((s) => s.transcripts.flatMap((t) => [...t.msgs.values()].map((m) => m.ts)));
    this.usageWindow = currentWindow(replies, now, this.settings.usageWindow);
    this.feed.track(this.sessions, now);
    const issues = formatIssues(scan.records, scan.malformed, scan.sessions);
    this.formatIssuesNow = issues.map((i) => i.text);
    this.formatIssues = this.formatWatch.update(issues, now);
    this.claudeVersion = String(scan.records.find((r) => r.version)?.version ?? "");
  }

  /** A feed line for something terminALL did in session `sid` (in its colour; `name` when it is no longer listed). */
  addFlow(ts: number, sid: string, name: string, kind: SentKind, text: string): void {
    const s = this.sessions.find((x) => x.sid === sid);
    this.feed.sent(ts, { sid, name: s?.name ?? name, color: s?.color ?? "" }, kind, text);
  }

  /** Looks for new transcripts and processes on the next refresh, whenever they were last looked for. */
  rescan(): void {
    this.claude.rescan();
    this.codex?.rescan();
    for (const r of this.others) r.rescan();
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
