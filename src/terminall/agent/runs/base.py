"""What every background run has in common: the events it reports and the three things terminALL can
do with it (start, answer an approval, stop). Each coding agent speaks its own protocol; an adapter
(claude.py, codex.py) turns it into these events, so nothing else in terminALL knows the difference.

A run is a coding agent working without a window, started by terminALL in a project folder with one
prompt. It asks terminALL (and so the user) before anything its own settings don't already allow,
and it ends by itself when its turn is over."""
from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Callable, Union

from ..providers import cli_env, find_cli


# ---------------------------------------------------------------------------- events
@dataclass(frozen=True)
class Started:
    session: str                 # the agent's own id for this conversation (its record on disk)


@dataclass(frozen=True)
class Activity:
    text: str                    # what it is doing now: a command, a file it edits


@dataclass(frozen=True)
class Message:
    text: str                    # something it wrote to the user


@dataclass(frozen=True)
class Approval:
    id: str                      # what answer() takes
    kind: str                    # "command", "file change", or the tool's name
    title: str                   # one line: what it wants to do
    detail: str = ""             # the full command or change, shown before the user decides


@dataclass(frozen=True)
class Resolved:
    id: str                      # an approval that no longer waits (answered, or withdrawn by the agent)


@dataclass(frozen=True)
class Finished:
    ok: bool                     # its turn completed (not failed, interrupted or stopped)
    answer: str                  # its final answer ("" when there is none)
    error: str = ""


Event = Union[Started, Activity, Message, Approval, Resolved, Finished]
EventSink = Callable[[Event], None]


class RunError(Exception):
    """A run that couldn't start: the message says why, for the user."""


# ---------------------------------------------------------------------------- the interface
class BackgroundRun(ABC):
    agent = ""                   # "claude" / "codex"

    def __init__(self, root: str, on_event: EventSink):
        self.root, self.on_event = root, on_event

    @abstractmethod
    def start(self, prompt: str) -> None:
        """Starts the agent in `root` with this prompt. Raises RunError when it can't."""

    @abstractmethod
    def answer(self, approval_id: str, allow: bool) -> bool:
        """The user's decision on an Approval. False when nothing waits under that id."""

    @abstractmethod
    def stop(self) -> None:
        """Ends the run now (a Finished event with ok=False follows)."""


# ---------------------------------------------------------------------------- a run over a child process
STOP_GRACE = 3.0             # seconds between asking the process group to end and forcing it


class ProcessRun(BackgroundRun):
    """A run that talks JSON lines over a child process's stdin and stdout. Subclasses say how to start
    the agent (argv, begin) and translate its messages (handle, reply). The child gets its own process
    group, so stop() ends whatever it started too; stderr is drained so a chatty agent never blocks."""
    binary = ""                  # the command to look for (find_cli)

    def __init__(self, root: str, on_event: EventSink):
        super().__init__(root, on_event)
        self.proc: subprocess.Popen | None = None
        self._write = threading.Lock()
        self._finished = threading.Event()
        self._stopping = False
        self._stderr: list[str] = []

    # ---- for subclasses
    @abstractmethod
    def argv(self, binary: str) -> list[str]: ...

    @abstractmethod
    def begin(self, prompt: str) -> None:
        """The first messages, written right after the process starts."""

    @abstractmethod
    def handle(self, message: dict) -> None:
        """One message from the agent, turned into events."""

    @abstractmethod
    def reply(self, approval_id: str, allow: bool) -> bool: ...

    def send(self, message: dict) -> None:
        with self._write:
            if self.proc and self.proc.stdin and not self.proc.stdin.closed:
                self.proc.stdin.write(json.dumps(message) + "\n")
                self.proc.stdin.flush()

    def finish(self, ok: bool, answer: str, error: str = "") -> None:
        """Reports the end once, then lets the process go."""
        if self._finished.is_set():
            return
        self._finished.set()
        self.on_event(Finished(ok, answer, error))
        self._end_process()

    # ---- the interface
    def start(self, prompt: str) -> None:
        binary = find_cli(self.binary)
        if not binary:
            raise RunError(f"{self.binary} isn't installed (or isn't on PATH), so it can't run in the background.")
        if not os.path.isdir(self.root):
            raise RunError(f"The project folder {self.root} doesn't exist any more.")
        try:
            self.proc = subprocess.Popen(self.argv(binary), cwd=self.root, env=cli_env(), text=True, bufsize=1,
                                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                         start_new_session=True)
        except OSError as e:
            raise RunError(f"{self.binary} couldn't be started: {e.strerror or e}") from e
        watch(self.proc.pid)
        threading.Thread(target=self._drain_stderr, daemon=True).start()
        threading.Thread(target=self._read, daemon=True).start()
        try:
            self.begin(prompt)
        except OSError as e:
            self.stop()
            raise RunError(f"{self.binary} stopped right after starting: {e.strerror or e}") from e

    def answer(self, approval_id: str, allow: bool) -> bool:
        if self._finished.is_set():
            return False
        try:
            return self.reply(approval_id, allow)
        except OSError:
            return False

    def stop(self) -> None:
        self._stopping = True
        self._end_process()
        self.finish(False, "", "Stopped.")

    # ---- the process
    def _read(self) -> None:
        assert self.proc and self.proc.stdout
        for line in self.proc.stdout:
            line = line.strip()
            if not line:
                continue
            try:
                message = json.loads(line)
            except ValueError:
                continue                      # not a protocol line (a stray print): skip it
            if isinstance(message, dict):
                try:
                    self.handle(message)
                except Exception as e:        # one odd message must not lose the run
                    self.on_event(Activity(f"(couldn't read a message from {self.binary}: {type(e).__name__})"))
        code = self.proc.wait()
        if not self._finished.is_set():
            last = next((x for x in reversed(self._stderr) if x.strip()), "")
            why = "Stopped." if self._stopping else f"{self.binary} ended (exit code {code})" + (f": {last}" if last else ".")
            self.finish(False, "", why)

    def _drain_stderr(self) -> None:
        assert self.proc and self.proc.stderr
        for line in self.proc.stderr:
            self._stderr = (self._stderr + [line.strip()[:300]])[-20:]

    def _end_process(self) -> None:
        p = self.proc
        if not p or p.poll() is not None:
            return
        # what it started in a session of its own (Claude's background tasks) isn't in its process group
        tree = descendants(p.pid)
        with self._write:
            try:
                if p.stdin and not p.stdin.closed:
                    p.stdin.close()
            except OSError:
                pass
        signal_all(p.pid, tree, signal.SIGTERM)

        def force():
            try:
                p.wait(timeout=STOP_GRACE)
            except subprocess.TimeoutExpired:
                pass
            time.sleep(0.2)
            signal_all(p.pid, [pid for pid in tree if alive(pid)], signal.SIGKILL)
        threading.Thread(target=force, daemon=True).start()


# A watchdog per run: a tiny process whose parent is terminALL. If terminALL ends without stopping its runs
# (it crashed, or was killed), the watchdog is handed to launchd and ends the run's whole process tree, so
# no agent works on where nobody sees what it asks. It ends by itself once the run has.
WATCHDOG = """
import os, signal, subprocess, sys, time
run = int(sys.argv[1])
def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False
def tree(pid):
    out = subprocess.run(["/bin/ps", "-axo", "pid=,ppid="], capture_output=True, text=True).stdout
    kids = {}
    for line in out.split("\\n"):
        p = line.split()
        if len(p) == 2:
            kids.setdefault(int(p[1]), []).append(int(p[0]))
    found, todo = [], [pid]
    while todo:
        for c in kids.get(todo.pop(), []):
            found.append(c)
            todo.append(c)
    return found
def end(pids, sig):
    for pid in pids:
        try:
            os.kill(pid, sig)
        except OSError:
            pass
parent = os.getppid()
while alive(run):
    if os.getppid() != parent:
        pids = [run] + tree(run)
        end(pids, signal.SIGTERM)
        time.sleep(3)
        end([p for p in pids if alive(p)], signal.SIGKILL)
        break
    time.sleep(2)
"""


def watch(pid: int) -> None:
    """Starts the watchdog for a run's process (see WATCHDOG). Best effort: a run starts without one."""
    try:
        subprocess.Popen([sys.executable, "-c", WATCHDOG, str(pid)], stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError:
        pass


def descendants(pid: int) -> list[int]:
    """Every process below `pid` (children, theirs, …), from one ps listing."""
    try:
        out = subprocess.run(["/bin/ps", "-axo", "pid=,ppid="], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    children: dict[int, list[int]] = {}
    for line in out.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
            children.setdefault(int(parts[1]), []).append(int(parts[0]))
    found, todo = [], [pid]
    while todo:
        for child in children.get(todo.pop(), []):
            found.append(child)
            todo.append(child)
    return found


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except (ProcessLookupError, PermissionError):
        return False


def signal_all(group: int, pids: list[int], sig: int) -> None:
    """Signals the run's process group, then each process found below it (only those: a pid seen in the
    listing that ended meanwhile is skipped)."""
    try:
        os.killpg(group, sig)
    except (ProcessLookupError, PermissionError):
        pass
    for pid in pids:
        try:
            os.kill(pid, sig)
        except (ProcessLookupError, PermissionError):
            pass


def one_line(text: str, limit: int = 300) -> str:
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[:limit - 1] + "…"
