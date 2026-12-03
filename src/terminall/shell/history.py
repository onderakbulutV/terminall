"""Reads the command records terminall.zsh writes (format in the script's header), a little at a time.

Each file is read from where the last read stopped, identified by its device and inode: a replaced
or truncated file is read again from the start, and a deleted one takes its records with it. Only
complete lines are used (a line still being written waits for the next read); malformed and oversized
lines are skipped. Starts and finishes are paired by shell instance and sequence number, so a record
read twice counts once. Memory stays bounded: records older than the history window are dropped, and
at most MAX_COMMANDS are kept. Nothing here decides whether an unfinished command is still running:
that needs the processes, which the store has."""
from __future__ import annotations

import os
import re
import time
from dataclasses import dataclass, field

VERSION = "T1"
SUFFIX = ".log"
NAME_RE = re.compile(r"^([0-9]+-[0-9]+-[0-9]+)\.([0-9]+)\.log$")    # <shell id>.<segment>.log
MAX_RECORD = 64 * 1024            # bytes in one line; longer lines are skipped
READ_BUDGET = 4 * 1024 * 1024     # bytes read from all files in one refresh (the rest waits for the next)
MAX_COMMANDS = 5000               # commands kept in memory, newest first
RETENTION = 7 * 24 * 3600         # closed segments untouched this long are removed (the script does the same)
_ESCAPE_RE = re.compile(r"\\(.)", re.S)
_UNESCAPE = {"\\": "\\", "t": "\t", "n": "\n", "r": "\r"}


def escape(text: str) -> str:
    """The script's escaping, for tests and fixtures: \\ \\t \\n \\r."""
    return text.replace("\\", "\\\\").replace("\t", "\\t").replace("\n", "\\n").replace("\r", "\\r")


def unescape(text: str) -> str:
    return _ESCAPE_RE.sub(lambda m: _UNESCAPE.get(m.group(1), m.group(1)), text)


@dataclass(frozen=True)
class Shell:
    """One shell instance (a zsh that sourced the script; `exec zsh` starts a new one with the same pid)."""
    id: str
    pid: int
    tty: str
    started: float


@dataclass
class Command:
    shell: Shell
    seq: int
    started: float
    cwd: str
    text: str
    flags: str = "-"             # "-" as typed, "t" cut short, "u" the typed text wasn't available
    finished: float | None = None
    status: int | None = None    # None: no finish recorded (yet)

    @property
    def key(self) -> tuple[str, int]:
        return self.shell.id, self.seq


@dataclass
class _Source:
    """What has been read from one file."""
    path: str
    shell_id: str
    segment: int
    ident: tuple[int, int] = (0, 0)       # (st_dev, st_ino)
    offset: int = 0
    skipping: bool = False                # inside an oversized line: skip to its end
    shell: Shell | None = None
    starts: dict[int, tuple[float, str, str, str]] = field(default_factory=dict)   # seq -> (ts, flags, cwd, text)
    finishes: dict[int, tuple[float, int]] = field(default_factory=dict)          # seq -> (ts, status)


class HistoryReader:
    def __init__(self, folder: str):
        self.folder = folder
        self._sources: dict[str, _Source] = {}
        self.skipped = 0                  # malformed or oversized lines seen (for tests and debugging)

    def read(self, since: float = 0.0) -> list[Command]:
        """Reads what was appended since the last call; returns every known command started at or after
        `since`, oldest first, with its finish when one was recorded."""
        try:
            names = os.listdir(self.folder)
        except OSError:
            names = []                    # no folder (yet), or it was deleted: nothing recorded
        present = set()
        budget = READ_BUDGET
        for name in sorted(names):
            m = NAME_RE.match(name)
            if not m:
                continue
            path = os.path.join(self.folder, name)
            present.add(path)
            budget -= self._read_file(path, m.group(1), int(m.group(2)), budget)
        for path in list(self._sources):
            if path not in present:
                del self._sources[path]   # deleted: its records go too
        self._trim(since)
        return self.commands(since)

    def commands(self, since: float = 0.0) -> list[Command]:
        shells: dict[str, Shell] = {}
        finishes: dict[tuple[str, int], tuple[float, int]] = {}
        for src in self._sources.values():
            if src.shell and src.shell.id not in shells:
                shells[src.shell.id] = src.shell
            for seq, fin in src.finishes.items():
                finishes[(src.shell_id, seq)] = fin
        out: dict[tuple[str, int], Command] = {}
        for src in sorted(self._sources.values(), key=lambda s: (s.shell_id, s.segment)):
            shell = shells.get(src.shell_id) or Shell(src.shell_id, 0, "", 0.0)
            for seq, (ts, flags, cwd, text) in src.starts.items():
                if ts < since or (src.shell_id, seq) in out:
                    continue
                fin = finishes.get((src.shell_id, seq))
                out[(src.shell_id, seq)] = Command(shell, seq, ts, cwd, text, flags,
                                                   fin[0] if fin else None, fin[1] if fin else None)
        return sorted(out.values(), key=lambda c: (c.started, c.shell.id, c.seq))

    # ------------------------------------------------------------------ reading
    def _read_file(self, path: str, shell_id: str, segment: int, budget: int) -> int:
        """Reads new complete lines of one file; returns the bytes read."""
        try:
            fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
        except OSError:
            return 0
        try:
            st = os.fstat(fd)
            src = self._sources.get(path)
            ident = (st.st_dev, st.st_ino)
            if src is None or src.ident != ident or st.st_size < src.offset:
                src = self._sources[path] = _Source(path, shell_id, segment, ident)   # new, replaced or truncated
            if st.st_size <= src.offset or budget <= 0:
                return 0
            os.lseek(fd, src.offset, os.SEEK_SET)
            data = os.read(fd, min(st.st_size - src.offset, budget))
        except OSError:
            return 0
        finally:
            os.close(fd)
        start = 0
        while True:
            nl = data.find(b"\n", start)
            if nl < 0:
                break
            line = data[start:nl]
            if src.skipping:
                src.skipping = False      # the end of an oversized line
                self.skipped += 1
            elif len(line) > MAX_RECORD:
                self.skipped += 1
            else:
                self._record(src, line)
            start = nl + 1
        rest = len(data) - start
        if rest > MAX_RECORD or (src.skipping and rest):
            src.skipping = True           # an oversized line without its end yet: drop what there is
            start = len(data)
        src.offset += start               # an incomplete last line is read again next time
        return len(data)

    def _record(self, src: _Source, raw: bytes) -> None:
        parts = raw.decode("utf-8", "replace").split("\t")
        try:
            if parts[0] != VERSION:
                raise ValueError
            kind = parts[1]
            if kind == "H" and len(parts) == 7 and parts[2] == src.shell_id:
                src.shell = Shell(parts[2], int(parts[3]), parts[4], float(parts[5]))
            elif kind == "S" and len(parts) == 7 and parts[4] in ("-", "t", "u"):
                seq = int(parts[2])
                src.starts.setdefault(seq, (float(parts[3]), parts[4], unescape(parts[5]), unescape(parts[6])))
            elif kind == "F" and len(parts) == 5:
                src.finishes.setdefault(int(parts[2]), (float(parts[3]), int(parts[4])))
            else:
                raise ValueError
        except (ValueError, IndexError):
            self.skipped += 1

    def _trim(self, since: float) -> None:
        """Drops records older than the window, then the oldest beyond MAX_COMMANDS."""
        for src in self._sources.values():
            src.starts = {q: v for q, v in src.starts.items() if v[0] >= since}
            src.finishes = {q: v for q, v in src.finishes.items() if v[0] >= since}
        times = sorted((v[0] for src in self._sources.values() for v in src.starts.values()), reverse=True)
        if len(times) > MAX_COMMANDS:
            cut = times[MAX_COMMANDS - 1]
            for src in self._sources.values():
                src.starts = {q: v for q, v in src.starts.items() if v[0] >= cut}
                src.finishes = {q: v for q, v in src.finishes.items() if v[0] >= cut}

    # ------------------------------------------------------------------ maintenance
    def prune(self, alive, now: float | None = None, retention: float = RETENTION) -> list[str]:
        """Removes closed segments untouched for `retention` seconds and returns their paths. A segment is
        closed when its shell has a newer one, or when `alive(shell)` says that shell instance is gone;
        the current segment of a running shell is never removed."""
        now = time.time() if now is None else now
        try:
            names = os.listdir(self.folder)
        except OSError:
            return []
        files = [(m.group(1), int(m.group(2)), name) for name in names if (m := NAME_RE.match(name))]
        newest: dict[str, int] = {}
        for sid, seg, _ in files:
            newest[sid] = max(seg, newest.get(sid, 0))
        removed = []
        for sid, seg, name in files:
            path = os.path.join(self.folder, name)
            try:
                if now - os.stat(path).st_mtime < retention:
                    continue
            except OSError:
                continue
            if seg == newest[sid]:
                src = self._sources.get(path)
                shell = src.shell if src else None
                if shell is None or alive(shell):
                    continue
            try:
                os.remove(path)
                removed.append(path)
            except OSError:
                pass
        return removed


# ---------------------------------------------------------------------- which shells are still open
START_SLACK = 2.0    # seconds: ps reports ages in whole seconds


def live_shells(shells, procs: dict[int, tuple[str, str, int]], now: float) -> dict[str, str]:
    """Shell instances that are still running, verified rather than assumed: shell id -> tty.
    procs: pid -> (tty, program, age in seconds), from processes.process_ages(). An instance counts
    when its pid is a zsh on the same tty that started no later than the instance did, so a pid or a
    tty used again by another process doesn't match. After `exec zsh` (same pid) the newest wins."""
    best: dict[int, Shell] = {}
    for s in shells:
        p = procs.get(s.pid) if s.pid else None
        if not p:
            continue
        tty, name, age = p
        if tty != s.tty or name != "zsh" or now - age > s.started + START_SLACK:
            continue
        if s.pid not in best or s.started > best[s.pid].started:
            best[s.pid] = s
    return {s.id: s.tty for s in best.values()}


def pid_alive(shell: Shell) -> bool:
    """For prune(): is the shell's pid still in use? (A reused pid keeps a file a little longer, no harm.)"""
    if shell.pid <= 0:
        return False
    try:
        os.kill(shell.pid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        pass
    return True
