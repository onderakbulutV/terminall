"""Shared fixtures. Everything here is synthetic: no real transcripts, no real terminals."""
from __future__ import annotations

import json
import subprocess
import time
from datetime import datetime, timezone

import pytest

from terminall import store as store_module
from terminall.store import Store
from terminall.system import terminal_app
from terminall.system.terminal_app import TerminalGateway


@pytest.fixture(autouse=True)
def no_real_terminal(monkeypatch):
    """No test reaches Terminal.app, whatever a fake gateway forgets to override: every AppleScript call
    fails the test instead of typing into a real tab."""
    def refuse(script, *args, **kw):
        raise AssertionError("a test tried to run AppleScript against Terminal.app: " + " ".join(map(repr, args[:1])))
    monkeypatch.setattr(terminal_app, "_osascript", refuse)


class FakeGateway(TerminalGateway):
    """Records what would have been sent to Terminal.app instead of sending it."""

    def __init__(self, screen: str = "", foreground_claude: bool = True, tty_commands: list[str] | None = None,
                 before: str | None = None):
        self.calls: list[tuple] = []
        self.screen = screen
        self.before = before                     # what the screen shows until something is typed (None: `screen`)
        self.foreground_claude = foreground_claude
        self.commands = tty_commands if tty_commands is not None else ["-zsh"]
        self.notifications: list[tuple] = []     # kept apart from `calls`: they never touch a terminal
        self.clipboard: list[str] = []

    def type_text(self, tty, text):
        self.calls.append(("type", tty, text))
        return True, "ok"

    def read_screen(self, tty):
        if self.before is not None and not any(c[0] == "type" for c in self.calls):
            return self.before
        return self.screen

    def clear_input(self, tty):
        self.calls.append(("clear", tty))
        if self.before is not None:
            self.before = "─────\n❯ \n─────"     # the box is empty now
        return True, "ok"

    def type_command(self, tty, text):
        self.calls.append(("command", tty, text))
        return True, "ok"

    def shell_in_foreground(self, tty):
        return all(c.split()[0].rsplit("/", 1)[-1].lstrip("-") in ("zsh", "bash", "login") for c in self.commands)

    def read_tabs(self, ttys):
        return {}

    def open_window(self, path, mode="terminal", title=""):
        self.calls.append(("open", path, mode, title))
        return True, "ttys042"

    def focus(self, tty):
        self.calls.append(("focus", tty))
        return True, "ok"

    def interrupt(self, tty):
        self.calls.append(("interrupt", tty))
        return True, "ok"

    def close(self, tty):
        self.calls.append(("close", tty))
        return True, "ok"

    def copy_to_clipboard(self, text):
        self.clipboard.append(text)
        return True, ""

    def notify(self, title, message, sound="", tty=None, group=""):
        self.notifications.append((title, message))
        return True, ""

    def claude_in_foreground(self, tty):
        return self.foreground_claude

    def agent_in_foreground(self, tty, agent):
        return self.foreground_claude

    def tty_commands(self, tty):
        return self.commands


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat().replace("+00:00", "Z")


def line(**d) -> str:
    """One transcript line in Claude Code's compact JSON format (the parser's fast filter relies on it)."""
    return json.dumps(d, separators=(",", ":"), ensure_ascii=False)


def assistant(ts, msg_id, content, stop="tool_use", model="claude-opus-5-5", usage=None):
    return line(type="assistant", timestamp=iso(ts), cwd="/tmp/proj",
                message=dict(id=msg_id, model=model, stop_reason=stop, content=content,
                             usage=usage or {"input_tokens": 10, "output_tokens": 100,
                                             "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0}))


def user(ts, content):
    return line(type="user", timestamp=iso(ts), message=dict(role="user", content=content))


@pytest.fixture(autouse=True)
def made_up_process_starts(monkeypatch):
    """No test asks the real ps when a process started: every one (a terminal's shell, a codex process,
    terminALL itself) started at the same made-up second."""
    monkeypatch.setattr(store_module, "process_starts", lambda pids: {p: "20260101090000" for p in pids})


@pytest.fixture
def gateway():
    return FakeGateway()


@pytest.fixture
def store(tmp_path, gateway):
    (tmp_path / "sessions").mkdir()
    (tmp_path / "projects").mkdir()
    return Store(gateway, claude_dir=str(tmp_path), own_tty="ttys009")


TERMINAL = dict(tty="ttys005", idle=True, cmd="", label="api", title="", window="", cwd="/tmp", screen=[],
                known=True, last="", last_cmd="", run_sec=0, open_sec=60, fg_pid=None, shell_pid=1)


@pytest.fixture
def world(tmp_path, monkeypatch):
    """One live Claude session (ttys001) and one plain terminal (ttys005), all synthetic."""
    sessions = tmp_path / "sessions"
    sessions.mkdir()
    (tmp_path / "projects").mkdir()
    (sessions / "4242.json").write_text(json.dumps(dict(
        pid=4242, sessionId="s-1", cwd="/tmp", name="demo", status="idle",
        startedAt=int((time.time() - 60) * 1000), statusUpdatedAt=int(time.time() * 1000))))
    monkeypatch.setattr(store_module, "ps_info", lambda pids: {4242: ("ttys001", "claude")})
    monkeypatch.setattr(store_module, "scan_terminals", lambda gateway, exclude_tty=None: [dict(TERMINAL)])
    return str(tmp_path)


@pytest.fixture
def repo(tmp_path):
    """A git repo with one modified file (app.py), one untracked file (new.py) and an ignored name."""
    def run(*args):
        subprocess.run(["git", "-C", str(tmp_path), *args], check=True, capture_output=True)
    run("init", "-q")
    run("config", "user.email", "test@example.com")
    run("config", "user.name", "Test")
    (tmp_path / "app.py").write_text("a = 1\nb = 2\n")
    (tmp_path / ".gitignore").write_text("secret.txt\n")
    run("add", "-A")
    run("commit", "-q", "-m", "init")
    (tmp_path / "app.py").write_text("a = 1\nb = 3\n")
    (tmp_path / "new.py").write_text("x\ny\n")
    return tmp_path
