"""Plain terminals: every tty that isn't running Claude, with what it is running and its screen.

Process data comes from `ps`/`lsof` and works for any terminal app. Titles, screen contents and
the typed command line are read from Terminal.app only."""
from __future__ import annotations

import os
import re

from .formatting import one_line
from .system import processes
from .system.terminal_app import TerminalGateway

SHELLS = {"zsh", "bash", "fish", "sh", "tcsh", "nu", "dash"}
PROMPT_RE = re.compile(r"^[\w.-]+@[\w.-]+ .*?[%$#](?:\s(.*))?$")   # default zsh/bash prompt: user@host … %
GENERIC_TITLES = {"terminal", "zsh", "-zsh", "bash", "-bash", "login", ""}
LEADING_CD_RE = re.compile(r"^cd\s+(?:'[^']*'|\"[^\"]*\"|\S+)\s*&&\s*")
WINDOW_SIZE_RE = re.compile(r"\s+—\s+\d+×\d+$")


def short_cmd(args: str, n: int = 70) -> str:
    """Command line with absolute paths shortened to their last part."""
    toks = []
    for tk in args.split()[:10]:
        if tk.startswith("/") and len(tk) > 1:
            tk = os.path.basename(tk.rstrip("/")) or tk
        toks.append(tk)
    return one_line(" ".join(toks), n)


def _from_processes(tty: str, procs: list[dict]) -> dict:
    """What the tty runs according to its process group: idle shell or a foreground command."""
    shells = [p for p in procs if p["name"] in SHELLS]
    shell = min(shells, key=lambda p: p["pid"]) if shells else None
    tpgid = procs[0]["tpgid"]
    fg = [p for p in procs if p["pgid"] == tpgid]
    leader = next((p for p in fg if p["pid"] == tpgid), fg[0] if fg else shell)
    idle = leader is None or leader["name"] in SHELLS or leader["name"] == "login"
    return dict(tty=tty, idle=idle, cmd="" if idle else short_cmd(leader["args"]),
                fg_pid=None if idle else leader["pid"], run_sec=0 if idle else leader["sec"],
                parent=None if idle else leader.get("ppid"),   # the shell that started the command
                shell_pid=shell["pid"] if shell else (leader["pid"] if leader else 0),
                open_sec=shell["sec"] if shell else 0, cwd="", title="", window="",
                screen=[], known=False)


def apply_screen(t: dict) -> None:
    """Fills label, typed command and last output line from the screen lines already on `t`."""
    base = os.path.basename((t["cwd"] or "").rstrip("/"))
    t["label"] = (t["title"] if t["title"].lower() not in GENERIC_TITLES else "") or base or t["tty"]
    sc = t["screen"]
    typed = [m.group(1).strip() for m in (PROMPT_RE.match(ln) for ln in sc) if m and (m.group(1) or "").strip()]
    t["last_cmd"] = one_line(typed[-1], 120) if typed else ""
    last_prompt = next((ln for ln in reversed(sc) if PROMPT_RE.match(ln)), "")
    m = PROMPT_RE.match(last_prompt) if not t["idle"] and sc else None
    if m:
        typed_now = LEADING_CD_RE.sub("", (m.group(1) or "").strip())
        if typed_now:
            t["cmd"] = one_line(typed_now, 70)   # the typed command, loops/pipes included
            t["typed"] = True
    outs = [ln for ln in sc if not PROMPT_RE.match(ln)]
    t["last"] = outs[-1] if outs else (sc[-1] if sc else "")


def scan_terminals(gateway: TerminalGateway, exclude_tty: str | None = None) -> list[dict]:
    """Every tty not running Claude (and not `exclude_tty`, terminALL's own window), sorted by tty."""
    terms = []
    for tty, procs in processes.tty_process_table().items():
        if tty == exclude_tty or any(p["name"] in processes.AGENTS for p in procs):
            continue   # Claude and Codex sessions are listed separately
        terms.append(_from_processes(tty, procs))
    if not terms:
        return terms
    cwd = processes.working_dirs([t["fg_pid"] or t["shell_pid"] for t in terms if (t["fg_pid"] or t["shell_pid"])])
    tabs = gateway.read_tabs([t["tty"] for t in terms])
    for t in terms:
        t["cwd"] = cwd.get(t["fg_pid"] or t["shell_pid"]) or cwd.get(t["shell_pid"], "")
        tab = tabs.get(t["tty"])
        if tab:
            title, window, contents = tab
            t["known"] = True
            t["title"] = title.strip()
            t["window"] = WINDOW_SIZE_RE.sub("", window.strip())
            t["screen"] = [ln.rstrip() for ln in contents.splitlines() if ln.strip()][-40:]
        apply_screen(t)
    terms.sort(key=lambda t: t["tty"])
    return terms
