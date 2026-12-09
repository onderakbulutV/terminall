"""Which Codex sessions are open, and which rollout each one is writing.

Codex runs as a `codex` process in a terminal tab, but its rollout files are written by a shared
background server that keeps them open even after the tab's codex quits. So a session is "open"
while its `codex` process runs, and the process is linked to its thread (rollout) by, in order:

1. a thread id on its command line (`codex resume <id>`),
2. the thread title Codex prints in the tab's footer,
3. the only process in that folder: the thread attached most recently since it started.

When two processes share a folder and the footer doesn't tell them apart, the row is shown without
thread data rather than with a guess."""
from __future__ import annotations

import glob
import json
import os
import re
from dataclasses import dataclass

THREAD_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
ROLLOUT_ID = re.compile(r"rollout-[0-9T-]+-(" + THREAD_ID.pattern + r")")
ATTACH_SLACK = 5            # seconds: a thread attached just before its process's start time still counts


def codex_home() -> str:
    return os.environ.get("CODEX_HOME") or os.path.join(os.path.expanduser("~"), ".codex")


@dataclass
class CodexProcess:
    pid: int
    tty: str
    started: float
    args: str
    cwd: str = ""


@dataclass
class Thread:
    id: str
    path: str
    cwd: str
    attached: float         # when a codex process last opened it (its reference file), else its last activity
    name: str = ""


def processes(table: dict[str, list[dict]], now: float) -> list[CodexProcess]:
    """The codex processes running in terminals, one per tty (from processes.tty_process_table())."""
    found = []
    for tty, procs in table.items():
        codex = [p for p in procs if p["name"] == "codex" and "app-server" not in p["args"]]
        if codex:
            p = min(codex, key=lambda x: x["pid"])
            found.append(CodexProcess(p["pid"], tty, now - p["sec"], p["args"]))
    return found


def rollout_paths(home: str, since: float) -> list[str]:
    paths = []
    for p in glob.glob(os.path.join(home, "sessions", "*", "*", "*", "rollout-*.jsonl")):
        try:
            if os.path.getmtime(p) >= since:
                paths.append(p)
        except OSError:
            pass
    return paths


def thread_id(path: str) -> str:
    m = ROLLOUT_ID.search(os.path.basename(path))
    return m.group(1) if m else ""


def thread_names(home: str) -> dict[str, str]:
    """thread id -> the title Codex gave it (session_index.jsonl; the last line for an id wins)."""
    names = {}
    try:
        with open(os.path.join(home, "session_index.jsonl"), encoding="utf-8", errors="replace") as fh:
            for ln in fh:
                try:
                    d = json.loads(ln)
                except ValueError:
                    continue
                if isinstance(d, dict) and d.get("id") and d.get("thread_name"):
                    names[d["id"]] = str(d["thread_name"])
    except OSError:
        pass
    return names


def attach_times(home: str) -> dict[str, float]:
    """thread id -> when a codex process opened it (tui-thread-reference-capabilities/<id>)."""
    out = {}
    for p in glob.glob(os.path.join(home, "tui-thread-reference-capabilities", "*")):
        name = os.path.basename(p)
        if THREAD_ID.fullmatch(name):
            try:
                out[name] = os.path.getmtime(p)
            except OSError:
                pass
    return out


def _same_dir(a: str, b: str) -> bool:
    if not a or not b:
        return False
    return os.path.realpath(a) == os.path.realpath(b)


def _shows_dir(shown: str, cwd: str) -> bool:
    """Is `shown` how Codex prints the folder `cwd`? It writes ~ for home and shortens long paths with …"""
    shown = os.path.expanduser(shown)
    if shown == cwd or _same_dir(shown, cwd):
        return True
    if "…" in shown:
        head, _, tail = shown.partition("…")
        return bool(cwd) and cwd.startswith(head) and cwd.endswith(tail) and len(head) + len(tail) > 1
    return False


def footer_title(screen: str, cwd: str) -> str:
    """The thread title in Codex's footer ("model effort · folder · title"), or ""."""
    for ln in reversed([x.strip() for x in screen.splitlines() if x.strip()][-6:]):
        parts = [x.strip() for x in ln.split(" · ")]
        at = next((i for i, x in enumerate(parts[1:-1], 1) if _shows_dir(x, cwd)), None)
        if at is not None:
            return " · ".join(parts[at + 1:])
    return ""


VERIFIED = ("id", "title")        # how a process was linked to its thread for sure; "folder" is a likely guess


def match(procs: list[CodexProcess], threads: list[Thread], footers: dict[str, str],
          how: dict[int, str] | None = None) -> dict[int, str]:
    """pid -> thread id, for the processes whose thread can be told. how, when given, gets pid -> the rule
    that linked it: "id" (its command line), "title" (its footer) or "folder" (the only codex there)."""
    how = {} if how is None else how
    by_id = {t.id: t for t in threads}
    out: dict[int, str] = {}
    taken: set[str] = set()
    for p in procs:                                     # 1. `codex resume <id>`
        m = THREAD_ID.search(p.args)
        if m and m.group(0) in by_id:
            out[p.pid] = m.group(0)
            how[p.pid] = "id"
            taken.add(m.group(0))
    rest = [p for p in procs if p.pid not in out]
    for p in rest:
        cands = [t for t in threads if t.id not in taken and _same_dir(t.cwd, p.cwd)
                 and t.attached >= p.started - ATTACH_SLACK]
        title = footers.get(p.tty, "")
        named = [t for t in cands if title and t.name == title]
        if len(named) == 1:                             # 2. the title in the footer
            pick, how[p.pid] = named[0], "title"
        elif cands and sum(1 for q in rest if _same_dir(q.cwd, p.cwd)) == 1:
            pick, how[p.pid] = max(cands, key=lambda t: t.attached), "folder"   # 3. the only codex in this folder
        else:
            continue
        out[p.pid] = pick.id
        taken.add(pick.id)
    return out
