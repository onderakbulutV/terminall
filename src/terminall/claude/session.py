"""A Claude Code session: its live process record, transcripts and what it is doing right now."""
from __future__ import annotations

import glob
import os
import time
import zlib
from dataclasses import dataclass

from .. import config
from ..formatting import fmt_dur, one_line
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
RAW_SHELL = "shell"      # since 2.1.326: the turn is over, but a background shell command is still running

SUBAGENT_TOOLS = ("Agent", "Task")

AGENT_LABEL = {"claude": "Claude", "codex": "Codex"}

STANDARD_CONTEXT = 200_000
LARGE_CONTEXT = 1_000_000


def context_window(model: str, peak: int, large: bool) -> int:
    """Estimated context window. The transcript doesn't record it: a config override wins, then a
    1M-context model setting ("[1m]"), then any context already seen above the standard size."""
    if config.CONTEXT_WINDOW:
        return int(config.CONTEXT_WINDOW)
    if large or "[1m]" in (model or "") or peak > STANDARD_CONTEXT:
        return LARGE_CONTEXT
    return STANDARD_CONTEXT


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
    large_context: bool = False   # Claude Code's settings select a 1M-context model ("opus[1m]")
    agent: str = "claude"         # claude / codex
    # who the session's tags belong to (Store.tag_owner), and whether that survives a restart of terminALL
    tag_owner: str = ""
    tag_durable: bool = False

    @property
    def is_claude(self) -> bool:
        return self.agent == "claude"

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
        colors = config.SESSION_COLORS
        return colors[zlib.crc32(self.sid.encode()) % len(colors)]

    @property
    def is_busy(self) -> bool:
        return self.live and self.status == RAW_BUSY

    def context(self) -> tuple[int, int]:
        """(tokens in the main conversation's context now, estimated window size); (0, 0) when unknown."""
        if not self.main or not self.main.context:
            return 0, 0
        reported = getattr(self.main, "window", 0)          # Codex writes its window size down
        return self.main.context, reported or context_window(self.model, self.main.context_peak, self.large_context)

    def context_percent(self) -> int | None:
        used, window = self.context()
        return round(used * 100 / window) if window else None

    def quiet_for(self, now: float) -> float:
        """While working: seconds since anything was written to its transcripts (subagents included)."""
        if not self.is_busy:
            return 0.0
        return max(0.0, now - max(self.last_ts, self.status_since))

    def is_stuck(self, now: float) -> bool:
        """Working, but silent for STUCK_MINUTES with no tool or subagent it could be waiting on.
        A long-running tool (a test suite, a build) is not stuck: activity() reports it separately."""
        if self.quiet_for(now) < config.STUCK_MINUTES * 60:
            return False
        if any(tr.pending for tr in self.transcripts):
            return False
        return not any(a.agent_running(now) for a in self.agents)

    def totals(self, since: float = 0.0, until: float = float("inf")) -> tuple[float, int, int]:
        """(cost, output tokens, total tokens) of messages from `since` until `until`, subagents included."""
        c = o = tot = 0
        for tr in self.transcripts:
            for ts, mc, mo, mt, _ in tr.msgs.values():
                if since <= ts < until:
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
            now = time.time()
            if pend:
                e = pend[-1]
                pre = "⤷ agent · " if e.agent else ""
                if self.quiet_for(now) >= config.STUCK_MINUTES * 60:
                    return WORKING, f"⏳ {pre}{e.tool} running for {fmt_dur(now - e.ts)}: {e.text}"
                return WORKING, f"{pre}{e.tool}: {e.text}"
            if self.is_stuck(now):
                return WORKING, f"⚠ no output for {fmt_dur(self.quiet_for(now))} — it may be stuck (/interrupt stops it)"
            if self.main and self.main.last_kind == "text":
                return WORKING, "writing reply…"
            return WORKING, "thinking…"
        if self.status == RAW_WAITING:
            if pend:
                e = pend[-1]
                return INPUT, f"waiting for your answer · {e.tool}: {e.text}"
            return INPUT, "waiting for your answer"
        if self.status == RAW_SHELL:
            return IDLE, "⤷ a background command is running"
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


def session_counts(sessions) -> str:
    """"3 Claude · 1 Codex · " for the open sessions (Codex only when there is one)."""
    live = [s for s in sessions if s.live]
    codex = sum(1 for s in live if s.agent == "codex")
    return f"{len(live) - codex} Claude · " + (f"{codex} Codex · " if codex else "")
