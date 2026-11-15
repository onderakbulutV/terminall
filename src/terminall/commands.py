"""The command field (/create, /focus, /help), without any UI code."""
from __future__ import annotations

import os
import shlex
from dataclasses import dataclass

from .formatting import short_path
from .messaging import Outcome, Step
from .store import Store
from .system.terminal_app import TerminalGateway

COMMANDS = ["/create terminal-session", "/create claude-session", "/focus", "/help"]
HELP_TEXT = ("Commands:\n"
             "/create terminal-session [folder] [--name name]  → new Terminal window\n"
             "/create claude-session [folder] [--name name]  → starts claude in a new window\n"
             "/focus  → brings the selected row's Terminal window to the front\n"
             "/help  → this list\n"
             "Without a folder, the selected row's folder is used.")
CREATE_USAGE = "Usage: /create terminal-session [folder] [--name name]  or  /create claude-session …"


@dataclass
class Command:
    name: str               # help | create | focus
    mode: str = ""          # create: terminal | claude
    path: str | None = None
    title: str = ""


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
    if c == "/focus":
        return Command("focus")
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
    def __init__(self, store: Store, gateway: TerminalGateway):
        self.store, self.gateway = store, gateway

    def run(self, raw: str, default_dir: str, selected_tty: str | None) -> Step:
        cmd = parse_command(raw)
        if isinstance(cmd, Outcome):
            return Step(cmd if cmd.message else None)
        if cmd.name == "help":
            return Step(Outcome(HELP_TEXT, title="terminALL", timeout=15))
        if cmd.name == "focus":
            return self._focus(selected_tty)
        return self._create(cmd, default_dir)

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

    def _focus(self, tty: str | None) -> Step:
        if not tty:
            return Step(Outcome("The selected row has no open window", severity="warning"))

        def work() -> Outcome:
            ok, res = self.gateway.focus(tty)
            return Outcome() if ok else Outcome(res, severity="error")

        return Step(work=work)
