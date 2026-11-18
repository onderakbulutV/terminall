"""Notices when Claude Code's files no longer look the way this parser expects.

Claude Code's session and transcript files are internal and undocumented, so a new version can change
them. The parser then skips what it can't read, and the dashboard would quietly show too little. This
turns the parser's counts into short, human-readable warnings instead (no UI code)."""
from __future__ import annotations

from .session import RAW_BUSY, RAW_IDLE, RAW_SHELL, RAW_WAITING, Session

KNOWN_STATUSES = {RAW_BUSY, RAW_IDLE, RAW_WAITING, RAW_SHELL}
MIN_BAD = 5               # a few odd lines are noise…
BAD_SHARE = 0.05          # …more than 5% of a session's messages is a pattern
MIN_LINES_FOR_SILENCE = 50


def format_issues(records: list[dict], malformed: int, sessions: list[Session]) -> list[tuple[str, str]]:
    """(kind, description) for each sign of a format change. records: the live session files
    (~/.claude/sessions/*.json); malformed: how many of those files lacked a session id or pid. Only
    live sessions are checked: old transcripts can be from older versions."""
    issues = []
    if malformed:
        issues.append(("session-file", f"{malformed} session file{'s' if malformed > 1 else ''} without a session id or pid"))
    unknown = sorted({str(r.get("status")) for r in records if r.get("status") not in KNOWN_STATUSES})
    if unknown:
        issues.append(("status", f"unknown session status {', '.join(unknown)}"))
    live = [s for s in sessions if s.live]
    good = sum(tr.records for s in live for tr in s.transcripts)
    bad = sum(tr.bad for s in live for tr in s.transcripts)
    if bad >= MIN_BAD and bad > BAD_SHARE * (good + bad):
        issues.append(("messages", f"{bad} of {good + bad} messages in open sessions couldn't be read"))
    silent = [s.name for s in live if s.main and s.main.lines_seen >= MIN_LINES_FOR_SILENCE and not s.main.records]
    if silent:
        issues.append(("silent", f"no messages found in the transcript of {', '.join(silent)}"))
    return issues


class FormatWatch:
    """Keeps only the issues that last: Claude Code rewrites its session files while it runs, so a
    single read can catch one half-written. An issue counts once it has been seen for `grace` seconds
    in a row."""

    def __init__(self, grace: float):
        self.grace = grace
        self._since: dict[str, float] = {}

    def update(self, issues: list[tuple[str, str]], now: float) -> list[str]:
        kinds = {kind for kind, _ in issues}
        self._since = {k: t for k, t in self._since.items() if k in kinds}
        for kind, _ in issues:
            self._since.setdefault(kind, now)
        return [text for kind, text in issues if now - self._since[kind] >= self.grace]


def warning_text(issues: list[str], version: str) -> str:
    who = f"Claude Code {version}" if version else "This Claude Code version"
    return (f"{who} may have changed its file format ({'; '.join(issues)}). The dashboard may be incomplete — "
            "please report it at https://github.com/onderakbulutV/terminall/issues")
