"""Process queries through `ps` and `lsof`, plus stopping a tty's programs before its window closes."""
from __future__ import annotations

import os
import signal
import subprocess
import sys
import time


def own_tty() -> str | None:
    """The tty this process runs in ("ttys002"), or None when it has no terminal (tests, pipes)."""
    try:
        return os.ttyname(sys.stdin.fileno()).replace("/dev/", "")
    except OSError:
        return None


def ps_info(pids: list[int]) -> dict[int, tuple[str, str]]:
    """pid -> (tty, command name)."""
    if not pids:
        return {}
    try:
        out = subprocess.run(["ps", "-o", "pid=,tty=,comm=", "-p", ",".join(map(str, pids))],
                             capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return {}
    res = {}
    for line in out.splitlines():
        parts = line.split(None, 2)
        if len(parts) >= 3 and parts[0].isdigit():
            res[int(parts[0])] = (parts[1], parts[2])
    return res


def tty_commands(tty: str) -> list[str]:
    """Command lines of every process on a tty."""
    try:
        out = subprocess.run(["ps", "-o", "args=", "-t", tty.replace("/dev/", "")],
                             capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return []
    return [ln.strip() for ln in out.splitlines() if ln.strip()]


AGENTS = ("claude", "codex")      # coding agents with their own rows; their tabs aren't plain terminals


def claude_in_foreground(tty: str) -> bool:
    return agent_in_foreground(tty, "claude")


def agent_in_foreground(tty: str, agent: str) -> bool:
    """Is `agent` (claude, codex) the foreground process of the tty? (If not, typed text would reach the shell.)"""
    try:
        out = subprocess.run(["ps", "-o", "stat=,comm=", "-t", tty.replace("/dev/", "")],
                             capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return False
    for line in out.splitlines():
        parts = line.split(None, 1)
        if len(parts) == 2 and "+" in parts[0] and agent in os.path.basename(parts[1]).lower():
            return True
    return False


SHELL_NAMES = {"zsh", "bash", "fish", "sh", "tcsh", "nu", "dash", "login"}


def shell_in_foreground(tty: str) -> bool:
    """Is a shell the foreground process of the tty, waiting at its prompt (no program running there)?"""
    try:
        out = subprocess.run(["ps", "-o", "stat=,comm=", "-t", tty.replace("/dev/", "")],
                             capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return False
    front = [os.path.basename(p[1].strip()).lstrip("-") for p in (ln.split(None, 1) for ln in out.splitlines())
             if len(p) == 2 and "+" in p[0]]
    return bool(front) and all(name in SHELL_NAMES - {"login"} for name in front)


def stop_tty_processes(tty: str, grace: float = 3.0) -> int:
    """Ends every process on the tty except its shell and login (SIGTERM, then SIGKILL after `grace`
    seconds). Returns how many were signalled. Used before closing a window so Terminal.app doesn't
    stop to ask about running processes."""
    def others() -> list[int]:
        try:
            out = subprocess.run(["ps", "-o", "pid=,args=", "-t", tty.replace("/dev/", "")],
                                 capture_output=True, text=True, timeout=3).stdout
        except Exception:
            return []
        pids = []
        for line in out.splitlines():
            parts = line.split(None, 1)
            if len(parts) == 2 and os.path.basename(parts[1].split()[0]).lstrip("-") not in SHELL_NAMES:
                pids.append(int(parts[0]))
        return pids

    signalled = 0
    for sig in (signal.SIGTERM, signal.SIGKILL):
        remaining = others()          # re-read each round: only processes that are still alive
        if not remaining:
            break
        for pid in remaining:
            try:
                os.kill(pid, sig)
                signalled += 1
            except OSError:
                pass
        deadline = time.time() + grace
        while time.time() < deadline and others():
            time.sleep(0.1)
    return signalled


def etime_sec(v: str) -> int:
    """Parses ps's elapsed time ("[[dd-]hh:]mm:ss") into seconds."""
    try:
        d = 0
        if "-" in v:
            dd, v = v.split("-", 1)
            d = int(dd)
        parts = [int(x) for x in v.split(":")]
        while len(parts) < 3:
            parts.insert(0, 0)
        return d * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]
    except Exception:
        return 0


def tty_process_table() -> dict[str, list[dict]]:
    """Every process attached to a tty, grouped by tty: pid, ppid, pgid, tpgid, sec (age), args, name."""
    try:
        out = subprocess.run(["ps", "-ax", "-o", "pid=,ppid=,pgid=,tpgid=,etime=,tty=,args="],
                             capture_output=True, text=True, timeout=4).stdout
    except Exception:
        return {}
    by_tty: dict[str, list] = {}
    for line in out.splitlines():
        parts = line.split(None, 6)
        if len(parts) < 7 or parts[5] in ("??", "-") or not parts[5].startswith("tty"):
            continue
        pid, ppid, pgid, tpgid, et, tty, args = parts
        name = os.path.basename(args.split()[0]).lstrip("-") if args.split() else ""
        by_tty.setdefault(tty, []).append(dict(pid=int(pid), ppid=int(ppid), pgid=int(pgid), tpgid=int(tpgid),
                                               sec=etime_sec(et), args=args, name=name))
    return by_tty


def process_ages(pids: list[int]) -> dict[int, tuple[str, str, int]]:
    """pid -> (tty, program name, seconds since it started), for the pids still running."""
    if not pids:
        return {}
    try:
        out = subprocess.run(["ps", "-o", "pid=,etime=,tty=,comm=", "-p", ",".join(map(str, pids))],
                             capture_output=True, text=True, timeout=3).stdout
    except Exception:
        return {}
    res = {}
    for line in out.splitlines():
        parts = line.split(None, 3)
        if len(parts) == 4 and parts[0].isdigit():
            res[int(parts[0])] = (parts[2], os.path.basename(parts[3].strip()).lstrip("-"), etime_sec(parts[1]))
    return res


MONTHS = {m: i for i, m in enumerate(("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov",
                                       "Dec"), 1)}


def process_starts(pids: list[int]) -> dict[int, str]:
    """pid -> when the process started, as "YYYYmmddHHMMSS" (local time, to the second), for the pids still
    running. A pid used again by a later process gets a different value, so (pid, start) names one process
    for as long as it runs, across restarts of terminALL. ps runs in the C locale: its month and day names
    otherwise follow the language of whoever started terminALL."""
    if not pids:
        return {}
    try:
        out = subprocess.run(["ps", "-o", "pid=,lstart=", "-p", ",".join(map(str, pids))], capture_output=True,
                             text=True, timeout=3, env={**os.environ, "LC_ALL": "C"}).stdout
    except Exception:
        return {}
    res = {}
    for line in out.splitlines():
        start = _lstart(line.split()[1:6]) if line.split() and line.split()[0].isdigit() else ""
        if start:
            res[int(line.split()[0])] = start
    return res


def _lstart(parts: list[str]) -> str:
    """["Wed", "Dec", "9", "17:30:54", "2026"] -> "20261209173054" ("" when it isn't that shape)."""
    if len(parts) != 5 or parts[1] not in MONTHS or not parts[2].isdigit() or not parts[4].isdigit():
        return ""
    clock = parts[3].split(":")
    if len(clock) != 3 or not all(x.isdigit() for x in clock):
        return ""
    return f"{int(parts[4]):04d}{MONTHS[parts[1]]:02d}{int(parts[2]):02d}" + "".join(f"{int(x):02d}" for x in clock)


def working_dirs(pids: list[int]) -> dict[int, str]:
    """pid -> current working directory."""
    if not pids:
        return {}
    cwd: dict[int, str] = {}
    try:
        lo = subprocess.run(["lsof", "-a", "-d", "cwd", "-Fn", "-p", ",".join(map(str, pids))],
                            capture_output=True, text=True, timeout=4).stdout
        cur = None
        for ln in lo.splitlines():
            if ln.startswith("p"):
                cur = int(ln[1:])
            elif ln.startswith("n") and cur:
                cwd[cur] = ln[1:]
    except Exception:
        pass
    return cwd
