"""The session timeline: what Claude Code and Codex sessions and the terminals did, as one searchable
list, newest first. No UI code: the window draws what build() returns.

Entries come from what the store already holds for the history window (`recent_hours`): prompts,
replies and tool calls from the transcripts, status changes and what terminALL sent from the feed,
the commands terminALL saw start and finish in plain terminals, and the commands zsh recorded through
terminALL's integration (store.shell_commands). A recorded command replaces what polling saw of the
same run. Nothing is read from disk here."""
from __future__ import annotations

import bisect
import re
import time
import zlib
from dataclasses import dataclass

from . import config
from .claude.session import AGENT_LABEL, Session
from .claude.transcript import clip
from .formatting import fmt_dur, one_line, short_path
from .store import Store, is_terminal_key

LIMIT = 300               # entries returned at most (newest first); the count says how many matched
TEXT_CHARS = 1500         # a prompt or reply's text in an entry; the replies view (y) has the rest
KINDS = ("prompt", "reply", "tool", "error", "terminal", "status", "sent")
FAILED_COMMAND = "failed-command"   # is:failed-command: recorded shell commands with a nonzero exit status
COMMAND_CHARS = 20000     # a recorded command's text in an entry
# A polling event this close to a recorded command of the same shell is the same run (seconds); the
# finish is noticed up to one terminal rescan late
POLL_SLACK = 3.0

# feed kinds (store.flow_extra) -> timeline kind
_FLOW_KINDS = {"start": "status", "done": "status", "open": "status", "close": "status",
               "topen": "terminal", "tstart": "terminal", "tdone": "terminal", "tclose": "terminal",
               "dash": "sent", "enter": "sent", "tcmd": "sent", "answer": "sent", "ctrlc": "sent", "closewin": "sent"}
_SENT_VERB = {"dash": "typed", "enter": "submitted", "tcmd": "ran", "answer": "answered", "ctrlc": "sent Ctrl+C",
              "closewin": "closed the window"}


@dataclass
class Entry:
    id: str
    ts: float
    kind: str               # one of KINDS
    provider: str           # Claude / Codex / Terminal / ""
    session: str            # the row's name
    key: str                # the row's key (session id or terminal key)
    project: str
    title: str
    tool: str = ""
    detail: str = ""
    output: str = ""
    status: str = ""        # done · 12s / failed / running / Exit 0 · 2s / Exit status unknown / ""
    agent: bool = False     # done by a subagent
    folder: str = ""        # a recorded shell command's starting folder
    failed: bool = False    # a recorded shell command that exited with a nonzero status

    def haystack(self) -> str:
        return "\n".join((self.title, self.detail, self.output, self.session, self.project, self.provider,
                          self.kind, self.tool, self.status, self.folder)).lower()


# Control characters (other than newline and tab) and bidirectional overrides are shown as escapes,
# so a recorded command can't move the cursor, ring, or reorder the text around it
_CONTROL_RE = re.compile("[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")


def literal(text: str) -> str:
    """Text shown exactly as typed, with control characters made visible (\\x1b, \\u202e)."""
    return _CONTROL_RE.sub(lambda m: f"\\x{ord(m.group()):02x}" if ord(m.group()) < 0x100
                           else f"\\u{ord(m.group()):04x}", text)


def _entry_id(key: str, kind: str, ts: float, title: str) -> str:
    return f"{key}|{kind}|{ts:.3f}|{zlib.crc32(title.encode()) & 0xffffffff:x}"


def session_entries(s: Session, project: str, since: float) -> list[Entry]:
    provider = AGENT_LABEL.get(s.agent, s.agent)
    out: list[Entry] = []

    def add(ts, kind, title, **kw):
        out.append(Entry(_entry_id(s.sid, kind, ts, title), ts, kind, provider, s.name, s.sid, project, title, **kw))

    for tr in s.transcripts:
        prompts = {round(ts, 3): text for ts, role, text in tr.turns if role == "user"}
        for e in tr.events:
            if e.ts < since:
                continue
            if e.kind == "prompt":
                full = prompts.get(round(e.ts, 3), e.text)
                add(e.ts, "prompt", one_line(full, 200), detail=clip(full, TEXT_CHARS), agent=e.agent)
                continue
            if e.error:
                status = "failed"
            elif e.done:
                status = f"done · {fmt_dur(max(0.0, e.done - e.ts))}"
            else:
                status = "running"
            add(e.ts, "error" if e.error else "tool", f"{e.tool}: {e.text}" if e.text else e.tool, tool=e.tool,
                detail=e.detail or e.path, output=e.output, status=status, agent=e.agent)
        for ts, role, text in tr.turns:
            if role == "assistant" and ts >= since:
                add(ts, "reply", one_line(text, 200), detail=clip(text, TEXT_CHARS), agent=tr is not s.main)
        if s.agent == "codex":                       # Codex's running calls aren't events until they return
            listed = {id(x) for x in tr.events}
            for e in tr.pending.values():
                if e.ts >= since and id(e) not in listed:
                    add(e.ts, "tool", f"{e.tool}: {e.text}", tool=e.tool, detail=e.detail or e.text, status="running")
    return out


def flow_entries(store: Store, key: str | None, since: float, names: dict[str, tuple[str, str]],
                 recorded=None) -> list[Entry]:
    """Status changes, terminal activity and what terminALL sent, from the feed. names: key -> (provider, project).
    recorded: a RecordedRuns; polling events of a run zsh recorded are left out."""
    out = []
    for x in store.flow_extra:
        kind = _FLOW_KINDS.get(x["kind"])
        if not kind or x["ts"] < since or (key and x["sid"] != key):
            continue
        if recorded and x["kind"] in ("tstart", "tdone") and recorded.covers(x):
            continue
        provider, project = names.get(x["sid"], ("Terminal" if is_terminal_key(x["sid"]) else "", ""))
        if kind == "sent":
            title = f"terminALL {_SENT_VERB.get(x['kind'], x['kind'])}" + (f": “{x['text']}”" if x["text"] else "")
        else:
            title = x["text"] or x["kind"]
        out.append(Entry(_entry_id(x["sid"], kind, x["ts"], title), x["ts"], kind, provider, x["name"], x["sid"],
                         project, title, detail=x["text"]))
    return out


class RecordedRuns:
    """When each recorded shell ran its commands, to recognise polling events of the same runs. A polling
    event is matched by the shell that started the command (its pid and tty, and the instance of that
    pid that was running then) and by time, never by its text."""

    def __init__(self, commands, now: float):
        by_shell: dict = {}
        for c in commands:
            by_shell.setdefault(c.shell, []).append(c)
        self._instances: dict[tuple[int, str], list] = {}     # (pid, tty) -> [(instance start, starts, ends)]
        for shell, cmds in by_shell.items():
            if not shell.pid:
                continue
            cmds.sort(key=lambda c: c.started)
            starts, ends = [], []
            for i, c in enumerate(cmds):
                nxt = cmds[i + 1].started if i + 1 < len(cmds) else now
                starts.append(c.started)
                ends.append(c.finished if c.finished is not None else nxt)
            self._instances.setdefault((shell.pid, shell.tty), []).append((shell.started, starts, ends))
        for runs in self._instances.values():
            runs.sort(key=lambda r: r[0])

    def covers(self, x: dict) -> bool:
        pid, sid = x.get("shell") or 0, x["sid"]
        if not pid or not is_terminal_key(sid):
            return False                      # which shell started it isn't known: polling stays
        runs = self._instances.get((pid, sid[len("term:"):]))
        if not runs:
            return False
        ts = x["ts"]
        current = [r for r in runs if r[0] <= ts + POLL_SLACK]
        if not current:
            return False
        _, starts, ends = current[-1]         # the instance of that pid running at the time (exec zsh)
        i = bisect.bisect_right(starts, ts + POLL_SLACK)
        return any(starts[j] - POLL_SLACK <= ts <= ends[j] + config.TERMINAL_RESCAN + POLL_SLACK
                   for j in range(max(0, i - 2), i))


def command_entries(store: Store, key: str | None, since: float, now: float) -> list[Entry]:
    """One entry per command recorded by the zsh integration. A command belongs to a terminal row only
    while its shell is verified to be open in that row; otherwise it shows in the all-sessions timeline."""
    latest: dict[str, int] = {}
    for c in store.shell_commands:
        latest[c.shell.id] = max(c.seq, latest.get(c.shell.id, 0))
    out = []
    for c in store.shell_commands:
        if c.started < since:
            continue
        tty = store.shell_live.get(c.shell.id)
        row = store.find_terminal(f"term:{tty}") if tty else None
        row_key = f"term:{tty}" if row else f"zsh:{c.shell.id}"
        if key and row_key != key:
            continue
        name = f"⌨ {row['label']}" if row else f"⌨ zsh · {c.shell.tty or 'no tty'}"
        if c.status is not None:
            status = f"Exit {c.status} · {fmt_dur(max(0.0, (c.finished or c.started) - c.started))}"
        elif tty and c.seq == latest[c.shell.id]:
            status = f"running · {fmt_dur(max(0.0, now - c.started))}"
        else:
            status = "Exit status unknown"
        text = literal(c.text)
        title = one_line(text, 200) if c.flags != "u" else "(zsh didn't pass the command text)"
        detail = clip(text, COMMAND_CHARS) if c.flags != "u" else ""
        if c.flags == "t":
            detail += "\n… (cut to its first 16,384 characters when it was recorded)"
        out.append(Entry(f"zsh|{c.shell.id}|{c.seq}", c.started, "terminal", "Terminal", name, row_key,
                         store.shell_projects.get(c.cwd, ""), title, detail=detail, status=status,
                         folder=literal(short_path(c.cwd)), failed=bool(c.status)))
    return out


def missing_history(store: Store, sessions: list[Session]) -> list[dict]:
    """Open sessions whose history can't be shown, and why."""
    out = []
    for s in sessions:
        if not s.live or s.main:
            continue
        if s.agent == "codex":
            reason = ("terminALL couldn't tell which Codex thread this window is running (another codex in the "
                      "same folder, or no message sent yet). Its history appears once it is linked; /focus shows "
                      "the window.")
        else:
            reason = "this session hasn't written a transcript yet (no message sent)."
        out.append({"key": s.sid, "session": s.name, "provider": AGENT_LABEL.get(s.agent, s.agent), "reason": reason})
    return out


def matches(entry: Entry, words: list[str], kinds: set[str], hay: str | None = None) -> bool:
    if kinds and entry.kind not in kinds and not (FAILED_COMMAND in kinds and entry.failed):
        return False
    hay = hay if hay is not None else entry.haystack()
    return all(w in hay for w in words)


def parse_query(query: str) -> tuple[list[str], set[str]]:
    """Words that must all appear (case-insensitive), and kinds from "is:error" style filters."""
    words, kinds = [], set()
    for w in (query or "").lower().split():
        if w == "is:" + FAILED_COMMAND:
            kinds.add(FAILED_COMMAND)
        elif w.startswith("is:") and w[3:] in KINDS:
            kinds.add(w[3:])
        elif w.startswith("is:") and w[3:] in ("failed", "failure", "errors"):
            kinds.add("error")
        else:
            words.append(w)
    return words, kinds


def build(store: Store, key: str | None, query: str = "", now: float | None = None, limit: int = LIMIT) -> dict:
    """The timeline of one row (`key`) or of everything (None). Call with the store lock held."""
    return finish(collect(store, key, now), query, limit)


def query(store: Store, key: str | None, text: str = "", limit: int = LIMIT) -> dict:
    """build() for the window: the entries are collected under the store lock, and sorted, searched and
    cut outside it, so a search doesn't hold up the refresh."""
    with store.lock:
        collected = collect(store, key)
    return finish(collected, text, limit)


def collect(store: Store, key: str | None, now: float | None = None) -> dict:
    """Everything the timeline needs from the store, as plain values. Call with the store lock held."""
    now = time.time() if now is None else now
    since = now - store.recent_hours * config.HOUR
    sessions = store.all_sessions()
    projects = {s.sid: store.project_of(s.cwd) for s in sessions}
    names = {s.sid: (AGENT_LABEL.get(s.agent, s.agent), projects[s.sid]) for s in sessions}
    for t in store.terms:
        names[f"term:{t['tty']}"] = ("Terminal", store.project_of(t["cwd"]))
    scope = None
    notes: list[str] = []
    if key:
        scope = store.find_session(key)
        if scope:
            sessions = [scope]
        elif is_terminal_key(key):
            sessions = []
            if key[len("term:"):] in store.shell_live.values():
                notes.append("Terminals have no transcript: this shows the commands zsh recorded in this terminal "
                             "(with their folder, duration and exit status) and what terminALL sent.")
            else:
                notes.append("Terminals have no transcript: this shows what terminALL saw since it started — commands "
                             "starting and finishing, and what it sent.")
                if store.shell_history_enabled():
                    notes.append("Only polling data for this terminal: its shell doesn't record commands through "
                                 "terminALL's zsh integration, so exit statuses aren't available.")
        else:
            sessions = []
    elif store.shell_history_enabled():
        recorded_ttys = set(store.shell_live.values())
        polled = [t for t in store.terms if t["tty"] not in recorded_ttys]
        if polled:
            notes.append(f"{len(polled)} terminal{'s' if len(polled) != 1 else ''} with only polling data (no zsh "
                         "integration): their commands show as started and finished, without exit statuses.")
    entries = []
    for s in sessions:
        entries += session_entries(s, projects.get(s.sid, ""), since)
    recorded = RecordedRuns(store.shell_commands, now) if store.shell_commands else None
    entries += flow_entries(store, key, since, names, recorded)
    if not scope:                             # every session, or a terminal row
        entries += command_entries(store, key, since, now)
    missing = missing_history(store, sessions)
    if scope and scope.main and not any(e.key == scope.sid and e.kind not in ("status", "sent") for e in entries):
        notes.append(f"No recorded activity from {scope.name} in the last {store.recent_hours:g} h.")
    if scope:
        title = f"Timeline · {scope.name}"
        status = scope.activity()[0]
        meta = {"provider": AGENT_LABEL.get(scope.agent, scope.agent), "session": scope.name, "status": status,
                "project": projects.get(scope.sid, "") or "", "folder": short_path(scope.cwd) if scope.cwd else "",
                "model": scope.model or ""}
    elif key and is_terminal_key(key):
        t = store.find_terminal(key)
        title = f"Timeline · ⌨ {t['label']}" if t else "Timeline · terminal"
        meta = {"provider": "Terminal", "session": t["label"] if t else "", "status": "" if not t else
                ("idle" if t["idle"] else "running"), "project": store.project_of(t["cwd"]) if t else "",
                "folder": short_path(t["cwd"]) if t and t["cwd"] else "", "model": ""}
    else:
        title = "Timeline · all sessions"
        meta = None
    return {"title": title, "scope": "row" if key else "all", "meta": meta, "hours": store.recent_hours,
            "entries": entries, "missing": missing, "notes": notes, "now": now}


def finish(collected: dict, query: str = "", limit: int = LIMIT) -> dict:
    """Sorts, searches and cuts what collect() gathered. Needs no lock."""
    entries = sorted(collected["entries"], key=lambda e: e.ts, reverse=True)
    words, kinds = parse_query(query)
    found = [e for e in entries if matches(e, words, kinds)] if (words or kinds) else entries
    now = collected["now"]
    return {
        "title": collected["title"],
        "scope": collected["scope"],
        "meta": collected["meta"],
        "hours": collected["hours"],
        "total": len(entries),
        "matched": len(found),
        "entries": [_json(e, now) for e in found[:limit]],
        "missing": collected["missing"],
        "notes": collected["notes"],
    }


def _json(e: Entry, now: float) -> dict:
    today = time.localtime(now)[:3] == time.localtime(e.ts)[:3]
    when = time.strftime("%H:%M:%S" if today else "%d.%m %H:%M", time.localtime(e.ts))
    return {"id": e.id, "ts": e.ts, "time": when, "kind": e.kind, "provider": e.provider, "session": e.session,
            "key": e.key, "project": e.project, "title": e.title, "tool": e.tool, "detail": e.detail,
            "output": e.output, "status": e.status, "agent": e.agent, "folder": e.folder, "failed": e.failed,
            "stamp": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(e.ts))}
