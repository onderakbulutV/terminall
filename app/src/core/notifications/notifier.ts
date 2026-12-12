// Notifications when a session needs you: it asks something, it finished, or it went quiet.
// Notifier.check compares each live session's status with the previous refresh and returns what to
// announce; send hands that to an injected poster. Nothing is sent for what was already true when
// terminALL started. The settings are passed on every call, so a change in Settings applies at once.
import { fmtDur, oneLine } from "@shared/format";
import type { Activity, Status } from "../claude/session";

/** What the notifier needs of a session (a Claude Code or Codex Session has it). */
export interface WatchedSession {
  sid: string;
  name: string;
  tty: string;
  live: boolean;
  activity(now: number): Activity;
  isStuck(now: number): boolean;
  quietFor(now: number): number;
}

export interface NotifySettings {
  notify: boolean;
  notifyInput: boolean;
  notifyFinished: boolean;
  notifyStuck: boolean;
  notifyMinWork: number;
  notifySound: string;
}

export interface SessionNotification {
  title: string;
  message: string;
  /** Clicking the notification shows this session's terminal. */
  tty: string;
  /** One notification group per session: a newer one replaces the older. */
  sid: string;
}

/** Posts one notification (the app's own notification code). */
export type PostNotification = (n: { title: string; message: string; sound: string; tty: string; group: string }) => void;

interface Seen {
  status: Status;
  /** When it entered this status. */
  since: number;
  /** A stuck notice was already sent for this working stretch. */
  stuck: boolean;
}

/** At most this many notifications at once: a burst (several sessions at once) shouldn't flood the screen. */
const MAX_AT_ONCE = 3;

export class Notifier {
  private readonly seen = new Map<string, Seen>();
  private started = false;

  constructor(private readonly post: PostNotification) {}

  /** Call after each refresh. Returns the notifications to send (none while they are switched off). */
  check(sessions: WatchedSession[], now: number, settings: NotifySettings): SessionNotification[] {
    const out: SessionNotification[] = [];
    const live = new Map(sessions.filter((s) => s.live).map((s) => [s.sid, s]));
    for (const [sid, s] of live) {
      const { status, doing } = s.activity(now);
      let prev = this.seen.get(sid);
      if (!prev || prev.status !== status) {
        const n = prev && this.started ? transition(s, prev, status, doing, now, settings) : null;
        if (n) out.push(n);
        prev = { status, since: now, stuck: false };
        this.seen.set(sid, prev);
      }
      if (status === "working" && !prev.stuck && s.isStuck(now)) {
        prev.stuck = true;
        if (this.started && settings.notifyStuck) {
          out.push({ title: `${s.name} may be stuck`, message: `Working, but no output for ${fmtDur(s.quietFor(now))}.`,
            tty: s.tty, sid: s.sid });
        }
      }
    }
    for (const sid of [...this.seen.keys()]) if (!live.has(sid)) this.seen.delete(sid);
    this.started = true;
    return settings.notify ? out : [];
  }

  /** Posts the notifications (the first few of a burst). */
  send(notices: SessionNotification[], settings: Pick<NotifySettings, "notifySound">): void {
    for (const n of notices.slice(0, MAX_AT_ONCE)) {
      this.post({ title: `terminALL · ${n.title}`, message: n.message, sound: settings.notifySound, tty: n.tty,
        group: n.sid ? `terminall.${n.sid}` : "terminall" });
    }
  }
}

/** The notification for a change of status, if it deserves one. */
function transition(s: WatchedSession, prev: Seen, status: Status, doing: string, now: number, settings: NotifySettings):
  SessionNotification | null {
  if (status === "input?" && settings.notifyInput) {
    return { title: `${s.name} needs your answer`, message: oneLine(doing, 120), tty: s.tty, sid: s.sid };
  }
  if (prev.status === "working" && status === "idle" && settings.notifyFinished) {
    const worked = now - prev.since;
    if (worked < settings.notifyMinWork) return null;
    const tail = doing.startsWith("⤷") ? " · a subagent is still running in the background" : "";
    return { title: `${s.name} finished`, message: `Worked for ${fmtDur(worked)}${tail}.`, tty: s.tty, sid: s.sid };
  }
  return null;
}
