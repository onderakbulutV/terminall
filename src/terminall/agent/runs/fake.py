"""Runs that start nothing: FakeRun for tests (they push events by hand) and DemoRun for --demo (a
short scripted run with one approval). Neither touches a process, a terminal or the agents' records."""
from __future__ import annotations

import threading

from .base import Activity, Approval, BackgroundRun, Finished, Message, Resolved, Started

DEMO_PACE = 2.5          # seconds between the demo run's steps


class FakeRun(BackgroundRun):
    def __init__(self, root, on_event, agent="claude"):
        super().__init__(root, on_event)
        self.agent = agent
        self.prompt: str | None = None
        self.answers: list[tuple[str, bool]] = []
        self.stopped = False
        self.waiting: set[str] = set()

    def start(self, prompt: str) -> None:
        self.prompt = prompt

    def emit(self, event) -> None:
        if isinstance(event, Approval):
            self.waiting.add(event.id)
        self.on_event(event)

    def answer(self, approval_id: str, allow: bool) -> bool:
        if approval_id not in self.waiting:
            return False
        self.waiting.discard(approval_id)
        self.answers.append((approval_id, allow))
        self.on_event(Resolved(approval_id))
        return True

    def stop(self) -> None:
        self.stopped = True
        self.on_event(Finished(False, "", "Stopped."))


class DemoRun(FakeRun):
    """Reads around, asks to run the tests, and answers once the user has decided."""

    def start(self, prompt: str) -> None:
        super().start(prompt)
        self._later(0.5, Started(f"demo-{self.agent}-run"))
        self._later(DEMO_PACE, Activity("Read README.md"))
        self._later(DEMO_PACE * 2, Message("I'll make the change, then run the tests."))
        self._later(DEMO_PACE * 3, Approval("demo-1", "command", "run npm test", "$ npm test"))

    def answer(self, approval_id: str, allow: bool) -> bool:
        if not super().answer(approval_id, allow):
            return False
        if allow:
            self._later(DEMO_PACE, Activity("runs npm test"))
            self._later(DEMO_PACE * 2, Finished(True, "Done: the change is in and all 42 tests pass."))
        else:
            self._later(DEMO_PACE, Finished(True, "Done: the change is in. I didn't run the tests, as you asked."))
        return True

    def stop(self) -> None:
        self.stopped = True
        self.on_event(Finished(False, "", "Stopped."))

    def _later(self, seconds: float, event) -> None:
        def fire():
            if not self.stopped:
                self.emit(event)
        t = threading.Timer(seconds, fire)
        t.daemon = True
        t.start()
