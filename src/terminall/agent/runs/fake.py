"""Runs that start nothing: FakeRun for tests (they push events by hand) and DemoRun for --demo (a
short scripted run with one approval). Neither touches a process, a terminal or the agents' records."""
from __future__ import annotations

import threading

from ..types import READ_ONLY_RULE
from .base import Activity, Approval, BackgroundRun, Finished, Message, Resolved, Started

DEMO_PACE = 2.5          # seconds between the demo run's steps


class FakeRun(BackgroundRun):
    """cleanup: when set, stop() waits for it before its run is over (its processes still ending);
    left: the processes it says outlived being stopped, until a test empties the list; unsure: that
    what it started couldn't be listed when it was stopped."""

    def __init__(self, root, on_event, agent="claude"):
        super().__init__(root, on_event)
        self.agent = agent
        self.prompt: str | None = None
        self.answers: list[tuple[str, bool]] = []
        self.stopped = False
        self.over = False
        self.waiting: set[str] = set()
        self.cleanup: threading.Event | None = None
        self.left: list[int] = []
        self.unsure = False

    def start(self, prompt: str) -> None:
        if not self.stopped:
            self.prompt = prompt

    def emit(self, event) -> None:
        if isinstance(event, Approval):
            self.waiting.add(event.id)
        if isinstance(event, Finished):
            if self.over:
                return
            self.over = True
        self.on_event(event)

    def leftover(self) -> list[int]:
        return list(self.left)

    def unverified(self) -> bool:
        return self.unsure

    def answer(self, approval_id: str, allow: bool) -> bool:
        if approval_id not in self.waiting:
            return False
        self.waiting.discard(approval_id)
        self.answers.append((approval_id, allow))
        self.on_event(Resolved(approval_id))
        return True

    def stop(self) -> None:
        self.stopped = True
        if self.cleanup is not None:
            self.cleanup.wait(10)
        self.emit(Finished(False, "", "Stopped.", tuple(self.left), self.unsure))


DEMO_PLAN = ("Plan (demo): 1. In src/api/client.ts, catch a response with status 429 and read its Retry-After "
             "header. 2. Wait that many seconds, at most 60, then send the same request once more. 3. Don't retry a "
             "second time: a second 429 shows the error as it does today. 4. Add tests in src/api/client.test.ts for a "
             "429 with and without Retry-After, and for a second 429.")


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
        if allow and READ_ONLY_RULE in (self.prompt or ""):       # an agent's planner: a plan, nothing changed
            self._later(DEMO_PACE, Activity("runs npm test"))
            self._later(DEMO_PACE * 2, Finished(True, DEMO_PLAN + self._report("Wrote the plan (demo).")))
        elif allow:
            self._later(DEMO_PACE, Activity("runs npm test"))
            self._later(DEMO_PACE * 2, Finished(True, "Done: the change is in and all 42 tests pass."
                                                     + self._report("Made the change; all 42 tests pass (demo).")))
        else:
            self._later(DEMO_PACE, Finished(True, "Done: the change is in. I didn't run the tests, as you asked."
                                            + self._report("Made the change; the tests weren't run (demo).")))
        return True

    def _report(self, summary: str) -> str:
        """The report an agent's step asks for (protocol.py), when it does."""
        from ...demo import sim_report
        return sim_report(self.prompt or "", summary)

    def _later(self, seconds: float, event) -> None:
        def fire():
            if not self.stopped:
                self.emit(event)
        t = threading.Timer(seconds, fire)
        t.daemon = True
        t.start()
