"""The one place that talks to the machine to *act*: Terminal.app through AppleScript, plus the
process checks the senders rely on. The app and the senders receive a gateway instance, so tests
can pass a fake and nothing real is ever typed into a terminal during a test."""
from __future__ import annotations

import re
import shlex
import shutil
import subprocess

from ..formatting import one_line
from . import processes

SEND_SCRIPT = """
on run argv
    set targetTty to item 1 of argv
    set msg to item 2 of argv
    tell application "Terminal"
        repeat with w in windows
            try
                repeat with t in tabs of w
                    if tty of t is targetTty then
                        do script msg in t
                        return "ok"
                    end if
                end repeat
            end try
        end repeat
    end tell
    return "notfound"
end run
"""

SCREEN_SCRIPT = """
on run argv
    set targetTty to item 1 of argv
    tell application "Terminal"
        repeat with w in windows
            try
                repeat with t in tabs of w
                    if tty of t is targetTty then return history of t
                end repeat
            end try
        end repeat
    end tell
    return ""
end run
"""

TABS_SCRIPT = """
on run argv
    set RS to (ASCII character 30)
    set US to (ASCII character 31)
    set out to ""
    tell application "Terminal"
        repeat with wi from 1 to count of windows
            try
                set w to window wi
                set wname to name of w
                repeat with ti from 1 to count of tabs of w
                    set t to tty of tab ti of w
                    if argv contains t then
                        set c to (contents of tab ti of w) as text
                        if length of c > 4000 then set c to text -4000 thru -1 of c
                        set ctitle to ""
                        try
                            set ctitle to custom title of tab ti of w
                        end try
                        set out to out & t & US & ctitle & US & wname & US & c & RS
                    end if
                end repeat
            end try
        end repeat
    end tell
    return out
end run
"""

CREATE_SCRIPT = """
on run argv
    set p to item 1 of argv
    set mode to item 2 of argv
    set ttl to item 3 of argv
    set cmd to "cd " & quoted form of p
    if mode is "claude" then set cmd to cmd & " && claude"
    if mode is "codex" then set cmd to cmd & " && codex"
    tell application "Terminal"
        set t to do script cmd
        if ttl is not "" then set custom title of t to ttl
        return tty of t
    end tell
end run
"""

FOCUS_SCRIPT = """
on run argv
    set target to item 1 of argv
    tell application "Terminal"
        repeat with w in windows
            try
                repeat with ti from 1 to count of tabs of w
                    if tty of tab ti of w is target then
                        set selected of tab ti of w to true
                        set index of w to 1
                        activate
                        return "ok"
                    end if
                end repeat
            end try
        end repeat
    end tell
    return "notfound"
end run
"""

INTERRUPT_SCRIPT = """
on run argv
    set targetTty to item 1 of argv
    tell application "Terminal"
        repeat with w in windows
            try
                repeat with t in tabs of w
                    if tty of t is targetTty then
                        do script (character id 3) in t
                        return "ok"
                    end if
                end repeat
            end try
        end repeat
    end tell
    return "notfound"
end run
"""

CLOSE_SCRIPT = """
on run argv
    set target to item 1 of argv
    tell application "Terminal"
        repeat with w in windows
            try
                set n to count of tabs of w
            on error
                set n to 0
            end try
            repeat with ti from 1 to n
                if tty of tab ti of w is target then
                    if n > 1 then return "multitab"
                    try
                        close w
                        return "ok"
                    on error errMsg
                        return "error: " & errMsg
                    end try
                end if
            end repeat
        end repeat
    end tell
    return "notfound"
end run
"""

NOTIFY_SCRIPT = """
on run argv
    if item 3 of argv is "" then
        display notification (item 2 of argv) with title (item 1 of argv)
    else
        display notification (item 2 of argv) with title (item 1 of argv) sound name (item 3 of argv)
    end if
end run
"""

TTY_RE = re.compile(r"ttys\d{1,4}")

# Empties a Claude Code or Codex input box without submitting it: Ctrl+N down to its last line, Ctrl+E to
# the end of that line, then Ctrl+U (the line up to the cursor) and Backspace (into the line above) once per
# line. On an empty box these keys do nothing, and so does the Enter that `do script` adds. Never Ctrl+C:
# Claude Code takes it as an interrupt while it works, and Codex quits on it when its box is empty. Kept
# short: sent as about 70 keys or more at once, they didn't clear a multi-line draft in Claude Code whose
# cursor had been moved up, and the Enter then submitted it. A box showing more than CLEAR_LINES lines is
# left alone (ClaudeMessenger.replace_draft).
CLEAR_LINES = 10
CLEAR_INPUT = "\x0e" * CLEAR_LINES + "\x05" + "\x15\x7f" * (CLEAR_LINES + 2)
# At a shell prompt: Ctrl+E to the end of the line, Ctrl+U to erase it (zsh, bash), then the command
CLEAR_COMMAND_LINE = "\x05\x15"


def clickable_notification(title: str, message: str, sound: str = "", tty: str | None = None,
                           group: str = "terminall", notifier: str | None = None) -> list[str] | None:
    """terminal-notifier command for a notification that, when clicked, brings the tty's Terminal window
    to the front (the /focus script). None when terminal-notifier isn't installed."""
    notifier = notifier or shutil.which("terminal-notifier")
    if not notifier:
        return None
    cmd = [notifier, "-title", title, "-message", message, "-group", group]
    if sound:
        cmd += ["-sound", sound]
    if tty and TTY_RE.fullmatch(tty):
        lines = [ln for ln in FOCUS_SCRIPT.strip().splitlines() if ln.strip()]
        focus = "osascript " + " ".join(f"-e {shlex.quote(ln)}" for ln in lines) + f" {shlex.quote(_dev(tty))}"
        cmd += ["-execute", focus]
    else:
        cmd += ["-activate", "com.apple.Terminal"]
    return cmd


NOT_FOUND = "was not found in a Terminal.app tab (iTerm and other terminals are not supported)"


def _dev(tty: str) -> str:
    return tty if tty.startswith("/dev/") else "/dev/" + tty


def _osascript(script: str, *args: str, timeout: float = 15) -> tuple[bool, str]:
    try:
        r = subprocess.run(["osascript", "-", *args], input=script, capture_output=True, text=True, timeout=timeout)
    except Exception as e:
        return False, f"osascript error: {e}"
    if r.returncode != 0:
        err = (r.stderr or "").strip()
        if "-1743" in err or "Not authorized" in err:
            return False, "macOS denied access: System Settings › Privacy & Security › Automation › allow Terminal"
        return False, f"osascript: {one_line(err, 120)}"
    return True, (r.stdout or "").strip()


class TerminalGateway:
    """Terminal.app and process access. Every method is a blocking call: run it off the UI thread."""

    # ---- Terminal.app
    def type_text(self, tty: str, text: str) -> tuple[bool, str]:
        """Types `text` into the tab followed by Enter. An empty text sends a lone Enter."""
        ok, res = _osascript(SEND_SCRIPT, _dev(tty), text)
        if ok and res == "notfound":
            return False, f"{tty} {NOT_FOUND}"
        return ok, res

    def clear_input(self, tty: str) -> tuple[bool, str]:
        """Empties the input box of the Claude Code or Codex session in the tab without submitting anything
        (CLEAR_INPUT). The caller checks first that the agent owns the terminal, and reads the screen after."""
        ok, res = _osascript(SEND_SCRIPT, _dev(tty), CLEAR_INPUT)
        if ok and res == "notfound":
            return False, f"{tty} {NOT_FOUND}"
        return ok, res

    def type_command(self, tty: str, text: str) -> tuple[bool, str]:
        """Runs a command at the shell prompt of the tab, in place of anything already typed on that line.
        Only for a shell in the foreground: a program running there would get the keys instead."""
        ok, res = _osascript(SEND_SCRIPT, _dev(tty), CLEAR_COMMAND_LINE + text)
        if ok and res == "notfound":
            return False, f"{tty} {NOT_FOUND}"
        return ok, res

    def read_screen(self, tty: str) -> str:
        """The tab's full scrollback, or "" when it can't be read."""
        ok, res = _osascript(SCREEN_SCRIPT, _dev(tty), timeout=10)
        return res if ok else ""

    def read_tabs(self, ttys: list[str]) -> dict[str, tuple[str, str, str]]:
        """tty -> (custom title, window name, visible contents) for the given ttys."""
        tabs: dict[str, tuple[str, str, str]] = {}
        if not ttys:
            return tabs
        ok, res = _osascript(TABS_SCRIPT, *[_dev(t) for t in ttys], timeout=8)
        if not ok:
            return tabs
        for rec in res.split("\x1e"):
            f = rec.split("\x1f")
            if len(f) >= 4:
                tabs[f[0].strip().replace("/dev/", "")] = (f[1], f[2], f[3])
        return tabs

    def open_window(self, path: str, mode: str = "terminal", title: str = "") -> tuple[bool, str]:
        """Opens a new window in `path` (starts claude or codex in it when mode is "claude" or "codex").
        Returns (ok, tty | error)."""
        ok, res = _osascript(CREATE_SCRIPT, path, mode, title)
        if not ok:
            return False, res
        return (True, res.replace("/dev/", "")) if res.startswith("/dev/") else (False, f"unexpected response: {res}")

    def focus(self, tty: str) -> tuple[bool, str]:
        ok, res = _osascript(FOCUS_SCRIPT, _dev(tty))
        if ok and res == "notfound":
            return False, f"{tty} {NOT_FOUND}"
        return ok, res

    def interrupt(self, tty: str) -> tuple[bool, str]:
        """Sends Ctrl+C (the ETX byte) to the tab, exactly like pressing it there."""
        ok, res = _osascript(INTERRUPT_SCRIPT, _dev(tty))
        if ok and res == "notfound":
            return False, f"{tty} {NOT_FOUND}"
        return ok, res

    def close(self, tty: str) -> tuple[bool, str]:
        """Stops the tab's programs (keeping the shell, so Terminal.app doesn't ask), then closes the tab
        or its window."""
        processes.stop_tty_processes(_dev(tty))
        ok, res = _osascript(CLOSE_SCRIPT, _dev(tty))
        if ok and res == "notfound":
            return False, f"{tty} {NOT_FOUND}"
        if ok and res.startswith("error:"):
            return False, f"its programs were stopped, but the tab could not be closed ({res[6:].strip()})"
        if ok and res == "multitab":
            # Terminal.app shows each tab as its own window, so this only happens with an older
            # Terminal that groups tabs in one scripted window, where a single tab can't be closed
            return False, "its programs were stopped, but Terminal can't close one tab of this window — close it there"
        return ok, res

    # ---- Notification Center
    def notify(self, title: str, message: str, sound: str = "", tty: str | None = None,
               group: str = "terminall") -> tuple[bool, str]:
        """Shows a macOS notification. With terminal-notifier installed, clicking it brings the tty's
        window to the front; otherwise it comes from osascript, where a click can't lead anywhere.
        The text is always passed as an argument, never inside a script."""
        cmd = clickable_notification(title, message, sound, tty, group)
        if cmd:
            try:
                if subprocess.run(cmd, capture_output=True, timeout=10).returncode == 0:
                    return True, ""
            except Exception:
                pass                       # fall back to a plain notification
        return _osascript(NOTIFY_SCRIPT, title, message, sound, timeout=5)

    # ---- clipboard
    def copy_to_clipboard(self, text: str) -> tuple[bool, str]:
        """Puts text on the macOS clipboard (pbcopy). Terminal.app ignores the escape sequence apps
        normally use for this (OSC 52), so the dashboard can't rely on it."""
        try:
            r = subprocess.run(["pbcopy"], input=text, text=True, capture_output=True, timeout=5)
        except Exception as e:
            return False, f"pbcopy: {e}"
        return (True, "") if r.returncode == 0 else (False, f"pbcopy: {one_line(r.stderr, 120)}")

    # ---- processes (used by the senders' safety checks)
    def tty_commands(self, tty: str) -> list[str]:
        return processes.tty_commands(_dev(tty))

    def claude_in_foreground(self, tty: str) -> bool:
        return self.agent_in_foreground(tty, "claude")

    def agent_in_foreground(self, tty: str, agent: str) -> bool:
        return processes.agent_in_foreground(_dev(tty), agent)

    def shell_in_foreground(self, tty: str) -> bool:
        return processes.shell_in_foreground(_dev(tty))
