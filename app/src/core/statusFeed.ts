import { fmtDur, oneLine } from "@shared/format";
import { RAW_BUSY, type Session } from "./claude/session";

export type StatusChange = "open" | "start" | "done" | "close";
/** What terminALL did in a session: typed text into its input box, pressed Enter, answered its question. */
export type SentKind = "dash" | "enter" | "answer";

export interface StatusEvent {
  ts: number;
  sid: string;
  name: string;
  color: string;
  kind: StatusChange | SentKind;
  text: string;
}

interface Seen {
  status: string;
  since: number;
  name: string;
  color: string;
}

const KEEP = 300;

/** Turns the open sessions' status changes into feed lines (opened, started working, finished, closed), and keeps
 *  the lines for what terminALL did in them (the Python store's add_flow). */
export class StatusFeed {
  events: StatusEvent[] = [];
  private seen = new Map<string, Seen>();
  private first = true;

  track(sessions: Session[], now: number): void {
    const live = new Map(sessions.filter((s) => s.live).map((s) => [s.sid, s]));
    if (!this.first) {
      for (const [sid, s] of live) this.compare(sid, s, now);
      for (const [sid, before] of this.seen) {
        if (!live.has(sid)) this.add({ ts: now, sid, name: before.name, color: before.color, kind: "close", text: "closed" });
      }
    }
    this.seen = new Map([...live].map(([sid, s]) => [sid, { status: s.status, since: s.statusSince || now, name: s.name, color: s.color }]));
    this.first = false;
  }

  private compare(sid: string, s: Session, now: number): void {
    const before = this.seen.get(sid);
    const line = { sid, name: s.name, color: s.color };
    if (!before) {
      this.add({ ...line, ts: now, kind: "open", text: "session opened" });
      return;
    }
    if (before.status === s.status) return;
    const at = s.statusSince || now;
    if (s.status === RAW_BUSY) this.add({ ...line, ts: at, kind: "start", text: "started working" });
    else if (before.status === RAW_BUSY) this.add({ ...line, ts: at, kind: "done", text: `finished · ${fmtDur(at - before.since)}` });
  }

  /** Notes something terminALL did in session `sid`: typed into it ("dash"), submitted ("enter") or answered
   *  its question ("answer"); `text` is cut to one line of 80 characters. */
  sent(ts: number, s: { sid: string; name: string; color: string }, kind: SentKind, text: string): void {
    this.add({ ts, sid: s.sid, name: s.name, color: s.color, kind, text: oneLine(text, 80) });
  }

  private add(event: StatusEvent): void {
    this.events.push(event);
    if (this.events.length > KEEP) this.events = this.events.slice(-200);
  }
}
