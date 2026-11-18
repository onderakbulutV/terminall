"""macOS notifications when a session needs you: it asks something, it finished, or it went quiet.

`Notifier.check` compares each live session's status label with the previous refresh and returns the
notifications to send; `send` hands them to the gateway. No UI code. Nothing is sent for what was
already true when terminALL started, and never from --once / --json (they don't create a Notifier)."""
from __future__ import annotations

from dataclasses import dataclass

from . import config
from .claude.session import IDLE, INPUT, WORKING, Session
from .formatting import fmt_dur, one_line
from .system.terminal_app import TerminalGateway


@dataclass
class Notice:
    title: str
    message: str
    tty: str | None = None       # clicking the notification brings this window to the front
    sid: str = ""                # one notification group per session: a newer one replaces the older


@dataclass
class _Seen:
    label: str
    since: float                 # when it entered this label
    stuck: bool = False          # a stuck notice was already sent for this working stretch


class Notifier:
    def __init__(self, gateway: TerminalGateway):
        self.gateway = gateway
        self._seen: dict[str, _Seen] = {}
        self._started = False

    def check(self, sessions: list[Session], now: float) -> list[Notice]:
        """Call after each refresh, with the store lock held."""
        out: list[Notice] = []
        live = {s.sid: s for s in sessions if s.live}
        for sid, s in live.items():
            label, doing = s.activity()
            prev = self._seen.get(sid)
            if prev is None or prev.label != label:
                if prev is not None and self._started:
                    n = self._transition(s, prev, label, doing, now)
                    if n:
                        out.append(n)
                self._seen[sid] = _Seen(label, now)
                prev = self._seen[sid]
            if label == WORKING and not prev.stuck and s.is_stuck(now):
                prev.stuck = True
                if self._started and config.NOTIFY_STUCK:
                    out.append(Notice(f"{s.name} may be stuck",
                                      f"Working, but no output for {fmt_dur(s.quiet_for(now))}.", s.tty, s.sid))
        for sid in [k for k in self._seen if k not in live]:
            del self._seen[sid]
        self._started = True
        return out if config.NOTIFY else []

    @staticmethod
    def _transition(s: Session, prev: _Seen, label: str, doing: str, now: float) -> Notice | None:
        if label == INPUT and config.NOTIFY_INPUT:
            return Notice(f"{s.name} needs your answer", one_line(doing, 120), s.tty, s.sid)
        if prev.label == WORKING and label == IDLE and config.NOTIFY_FINISHED:
            worked = now - prev.since
            if worked < config.NOTIFY_MIN_WORK:
                return None
            tail = " · a subagent is still running in the background" if doing.startswith("⤷") else ""
            return Notice(f"{s.name} finished", f"Worked for {fmt_dur(worked)}{tail}.", s.tty, s.sid)
        return None

    def send(self, notices: list[Notice]) -> None:
        """Blocking (terminal-notifier or osascript): call off the UI thread and outside the store lock."""
        for n in notices[:3]:            # a burst (several sessions at once) shouldn't flood the screen
            self.gateway.notify(f"terminALL · {n.title}", n.message, config.NOTIFY_SOUND,
                                tty=n.tty, group=f"terminall.{n.sid}" if n.sid else "terminall")
