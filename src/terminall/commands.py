"""The command field (/create, /close, /interrupt, /focus, /help), without any UI code."""
from __future__ import annotations

import os
import shlex
import time
from dataclasses import dataclass
from typing import Callable

from . import config
from .formatting import short_path
from .messaging import Outcome, Step
from .store import Store
from .system.terminal_app import TerminalGateway

COMMANDS = ["/create terminal-session", "/create claude-session", "/close", "/interrupt", "/focus", "/restart",
            "/help"]
HELP_TEXT = ("Commands (Tab completes):\n"
             "/create terminal-session [folder] [--name name]  → new Terminal window\n"
             "/create claude-session [folder] [--name name]  → starts claude in a new window\n"
             "/close  → closes the selected row's window (asks to confirm)\n"
             "/interrupt  → sends Ctrl+C to the selected row\n"
             "/focus  → brings the selected row's Terminal window to the front\n"
             "/restart  → restarts terminALL (picks up code and settings changes)\n"
             "/help  → this list\n"
             "Without a folder, the selected row's folder is used.")
CREATE_USAGE = "Usage: /create terminal-session [folder] [--name name]  or  /create claude-session …"
CLOSE_CONFIRM_TIMEOUT = 30


@dataclass
class Command:
    name: str               # help | create | close | interrupt | focus | restart
    mode: str = ""          # create: terminal | claude
    path: str | None = None
    title: str = ""


@dataclass
class Selection:
    """What a command acts on: the selected row of the sessions table."""
    key: str | None = None
    name: str = ""
    tty: str | None = None          # its window, when it has one
    folder: str = config.HOME       # where /create opens new windows
    is_claude: bool = False      # a coding agent's row (Claude or Codex), not a plain terminal
    agent: str = "claude"


@dataclass
class _PendingClose:
    key: str | None
    tty: str
    name: str
    ts: float


def parse_command(raw: str) -> Command | Outcome:
    """Parses one command line. Returns an Outcome describing the problem when it can't."""
    try:
        tok = shlex.split(raw)
    except ValueError as e:
        return Outcome(f"Could not parse the command: {e}", severity="error")
    if not tok:
        return Outcome("")
    if not tok[0].startswith("/"):
        tok[0] = "/" + tok[0]
    c = tok[0].lower()
    if c in ("/help", "/?"):
        return Command("help")
    if c == "/restart":
        return Command("restart")
    if c in ("/focus", "/close", "/interrupt"):
        return Command(c[1:])
    if c != "/create":
        return Outcome(f"Unknown command: {tok[0]} — /help", severity="warning")
    what = tok[1].lower() if len(tok) > 1 else ""
    if what in ("terminal-session", "terminal", "term"):
        mode = "terminal"
    elif what in ("claude-session", "claude"):
        mode = "claude"
    else:
        return Outcome(CREATE_USAGE, severity="warning", timeout=8)
    title, path, rest, i = "", None, tok[2:], 0
    while i < len(rest):
        if rest[i] in ("--name", "-n") and i + 1 < len(rest):
            title = rest[i + 1]
            i += 2
        else:
            path = rest[i]
            i += 1
    return Command("create", mode=mode, path=path, title=title)


class CommandRunner:
    def __init__(self, store: Store, gateway: TerminalGateway, own_tty: str | None = None,
                 clock: Callable[[], float] = time.time):
        self.store, self.gateway, self.own_tty, self.clock = store, gateway, own_tty, clock
        self.pending_close: _PendingClose | None = None   # /close waiting for Enter on an empty field

    def run(self, raw: str, sel: Selection) -> Step:
        cmd = parse_command(raw)
        if isinstance(cmd, Outcome):
            return Step(cmd if cmd.message else None)
        if cmd.name == "help":
            return Step(Outcome(HELP_TEXT, title="terminALL", timeout=15))
        if cmd.name == "restart":
            return Step(Outcome("Restarting terminALL…", restart=True))
        if cmd.name == "create":
            return self._create(cmd, sel.folder)
        if not sel.tty:
            return Step(Outcome("The selected row has no open window", severity="warning"))
        if sel.tty == self.own_tty:
            return Step(Outcome(f"This is terminALL's own window — /{cmd.name} doesn't act on it", severity="warning"))
        if cmd.name == "focus":
            return self._focus(sel.tty)
        if cmd.name == "interrupt":
            return self._interrupt(sel)
        return self._ask_to_close(sel)

    # ---- /close: two steps, like every other destructive send
    def confirm(self, sel: Selection) -> Step:
        """Enter on an empty command field: closes the window a /close is waiting on."""
        p = self.pending_close
        if not p:
            return Step()
        self.pending_close = None
        if self.clock() - p.ts > CLOSE_CONFIRM_TIMEOUT:
            return Step(Outcome("The /close confirmation expired — nothing was closed. Run /close again.",
                                severity="warning"))
        if sel.key != p.key:
            return Step(Outcome("The selection changed — nothing was closed. Select the row and run /close again.",
                                severity="warning"))

        def work() -> Outcome:
            ok, msg = self.gateway.close(p.tty)
            if not ok:
                return Outcome(f"Could not close {p.name}: {msg}", severity="error", timeout=8)
            self.store.request_terminal_rescan()
            self.store.add_flow(self.clock(), p.key or "", p.name, "closewin", "", config.TERMINAL_COLOR)
            return Outcome(f"■ Closed {p.name} ({p.tty})")

        return Step(work=work)

    def cancel(self) -> Outcome | None:
        if not self.pending_close:
            return None
        name, self.pending_close = self.pending_close.name, None
        return Outcome(f"/close cancelled — {name} stays open.")

    def is_close_pending(self) -> bool:
        return self.pending_close is not None

    def _ask_to_close(self, sel: Selection) -> Step:
        self.pending_close = _PendingClose(sel.key, sel.tty, sel.name, self.clock())
        what = (f"{sel.agent.capitalize()} stops and its window closes" if sel.is_claude
                else "its running program stops and the window closes")
        return Step(Outcome(f"Close {sel.name} ({sel.tty})? {what}. Press Enter on the empty command field to "
                            "confirm · Esc: cancel", severity="warning", timeout=8))

    # ---- one-step commands
    def _create(self, cmd: Command, default_dir: str) -> Step:
        path = os.path.abspath(os.path.expanduser(cmd.path)) if cmd.path else default_dir
        if not os.path.isdir(path):
            return Step(Outcome(f"Folder not found: {path}", severity="error"))

        def work() -> Outcome:
            ok, res = self.gateway.open_window(path, cmd.mode, cmd.title)
            if not ok:
                return Outcome(f"Could not open: {res}", severity="error", timeout=6)
            self.store.request_terminal_rescan()
            kind = "Claude session" if cmd.mode == "claude" else "Terminal"
            return Outcome(f"★ New {kind} opened: {res} · {short_path(path)}", timeout=6, select_tty=res)

        return Step(work=work)

    def _interrupt(self, sel: Selection) -> Step:
        def work() -> Outcome:
            ok, msg = self.gateway.interrupt(sel.tty)
            if not ok:
                return Outcome(msg, severity="error")
            self.store.add_flow(self.clock(), sel.key or "", sel.name, "ctrlc", "", config.TERMINAL_COLOR)
            return Outcome(f"⌃C sent to {sel.name}")

        return Step(work=work)

    def _focus(self, tty: str) -> Step:
        def work() -> Outcome:
            ok, res = self.gateway.focus(tty)
            return Outcome() if ok else Outcome(res, severity="error")

        return Step(work=work)
