"""Background runs: a coding agent working on one card without a window. base.py has the interface and
the events every agent's run reports; each adapter speaks one agent's protocol. A Runner picks the
adapter by agent name, so adding an agent is adding an adapter here."""
from __future__ import annotations

import time
from typing import Callable

from ..providers import find_cli
from .base import (Activity, Approval, BackgroundRun, Event, EventSink, Finished, Message, Resolved, RunError,
                   Started)
from .claude import ClaudeRun
from .codex import CodexRun
from .fake import DemoRun, FakeRun

ADAPTERS: dict[str, type[BackgroundRun]] = {"claude": ClaudeRun, "codex": CodexRun}


class Runner:
    """Creates runs. available(): the agents that can run here (their command is installed)."""

    def __init__(self, adapters: dict[str, Callable[[str, EventSink], BackgroundRun]] | None = None,
                 installed: Callable[[str], bool] | None = None):
        self.adapters = dict(ADAPTERS if adapters is None else adapters)
        self.installed = installed or (lambda agent: find_cli(getattr(self.adapters[agent], "binary", agent)) is not None)

    CHECK_EVERY = 60.0       # seconds an answer of available() is reused (it is asked on every refresh)

    def available(self) -> tuple[str, ...]:
        now = time.monotonic()
        cached = getattr(self, "_available", None)
        if cached is None or now - cached[0] > self.CHECK_EVERY:
            cached = self._available = (now, tuple(a for a in self.adapters if self.installed(a)))
        return cached[1]

    def create(self, agent: str, root: str, on_event: EventSink) -> BackgroundRun:
        if agent not in self.adapters:
            raise RunError(f"{agent} can't run in the background.")
        return self.adapters[agent](root, on_event)


def demo_runner() -> Runner:
    return Runner({a: (lambda root, sink, a=a: DemoRun(root, sink, agent=a)) for a in ADAPTERS},
                  installed=lambda agent: True)


__all__ = ["Activity", "Approval", "BackgroundRun", "Event", "Finished", "Message", "Resolved", "RunError",
           "Runner", "Started", "FakeRun", "DemoRun", "ClaudeRun", "CodexRun", "demo_runner"]
