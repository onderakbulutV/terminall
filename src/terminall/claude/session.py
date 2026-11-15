"""A Claude Code session: its live process record, transcripts and what it is doing right now."""
from __future__ import annotations

import glob
import os
import time
import zlib
from dataclasses import dataclass

from ..formatting import one_line
from .transcript import Transcript

# Status labels shown in the UI
WORKING = "working"
INPUT = "input?"
IDLE = "idle"
CLOSED = "closed"
STATUS_ORDER = {WORKING: 0, INPUT: 1, IDLE: 2, CLOSED: 3}

# Raw statuses written by Claude Code to ~/.claude/sessions/<pid>.json
RAW_BUSY = "busy"
RAW_IDLE = "idle"
RAW_WAITING = "waiting"

SESSION_COLORS = ["#f778ba", "#79c0ff", "#56d4dd", "#ffa657", "#d2a8ff", "#7ee787", "#ff7b72", "#e3b341"]
SUBAGENT_TOOLS = ("Agent", "Task")


@dataclass
class Session:
    sid: str
    name: str
    cwd: str
    live: bool
    status: str          # raw Claude Code status (RAW_*), empty when not live
    pid: int | None
    tty: str
    started: float
    status_since: float
    main: Transcript | None
    agents: list[Transcript]

    @property
    def transcripts(self) -> list[Transcript]:
        return ([self.main] if self.main else []) + self.agents

    @property
    def title(self) -> str:
        return (self.main.title if self.main else "") or ""

    @property
    def last_ts(self) -> float:
        return max([t.last_ts for t in self.transcripts] + [0])

    @property
    def model(self) -> str:
        return self.main.model if self.main else ""

    @property
    def color(self) -> str:
        return SESSION_COLORS[zlib.crc32(self.sid.encode()) % len(SESSION_COLORS)]

    @property
    def is_busy(self) -> bool:
        return self.live and self.status == RAW_BUSY

    def totals(self, since: float = 0.0) -> tuple[float, int, int]:
        """(cost, output tokens, total tokens) of messages since `since`, subagents included."""
        c = o = tot = 0
        for tr in self.transcripts:
            for ts, mc, mo, mt, _ in tr.msgs.values():
                if ts >= since:
                    c += mc; o += mo; tot += mt
        return c, o, tot

    def events(self):
        ev = [e for tr in self.transcripts for e in tr.events]
        ev.sort(key=lambda e: e.ts)
        return ev

    def spark(self, now: float, n: int = 12, span: float = 1800) -> list[int]:
        """Number of actions in the last `span` seconds, in n buckets (oldest to newest)."""
        b = [0] * n
        start = now - span
        for tr in self.transcripts:
            for e in tr.events:
                if e.ts >= start:
                    b[min(n - 1, int((e.ts - start) / span * n))] += 1
        return b

    def activity(self) -> tuple[str, str]:
        """(status label, what it is doing)"""
        if not self.live:
            return CLOSED, one_line(self.title or self.main.last_prompt if self.main else "", 80)
        pend = sorted((e for tr in self.transcripts for e in tr.pending.values()), key=lambda e: e.ts)
        waiting_on_agent = self._subagent_activity()
        if waiting_on_agent:
            return waiting_on_agent
        if self.status == RAW_BUSY:
            if pend:
                e = pend[-1]
                pre = "⤷ agent · " if e.agent else ""
                return WORKING, f"{pre}{e.tool}: {e.text}"
            if self.main and self.main.last_kind == "text":
                return WORKING, "writing reply…"
            return WORKING, "thinking…"
        if self.status == RAW_WAITING:
            if pend:
                e = pend[-1]
                return INPUT, f"waiting for your answer · {e.tool}: {e.text}"
            return INPUT, "waiting for your answer"
        if pend and time.time() - pend[-1].ts < 3600:
            e = pend[-1]
            return INPUT, f"{e.tool}: {e.text}"
        return IDLE, "waiting for input"

    def _subagent_activity(self) -> tuple[str, str] | None:
        """While the session itself only waits on running subagents, say so instead of "writing reply…"."""
        if self.status not in (RAW_BUSY, RAW_IDLE):
            return None
        now = time.time()
        running = sorted((a for a in self.agents if a.agent_running(now)), key=lambda a: a.last_ts)
        main_pend = [e for e in (self.main.pending.values() if self.main else []) if e.tool not in SUBAGENT_TOOLS]
        if not running or main_pend:
            return None
        a = running[-1]
        what = a.desc or "subagent"
        if len(running) > 1:
            what = f"{len(running)} subagents ({', '.join(x.desc or 'subagent' for x in running)})"
        cur = sorted(a.pending.values(), key=lambda e: e.ts)
        tail = f" · {cur[-1].tool}: {cur[-1].text}" if cur else ""
        if self.status == RAW_BUSY:
            return WORKING, f"⤷ waiting for subagent: {what}{tail}"
        return IDLE, f"⤷ subagent running in background: {what}{tail}"


def find_transcript(projects_dir: str, sid: str) -> str | None:
    hits = glob.glob(os.path.join(projects_dir, "*", f"{sid}.jsonl"))
    if not hits:
        return None
    return max(hits, key=lambda p: os.path.getmtime(p))
