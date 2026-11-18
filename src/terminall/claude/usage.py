"""The plan's 5-hour usage window, estimated from local transcripts.

Claude Code doesn't write the real window or its reset time to disk, so this reconstructs it the way
the plan counts: a window opens with the first message after the previous one ended (rounded down to
the hour) and lasts five hours. Usage from claude.ai or other machines isn't in the transcripts, so
the real window can have started earlier and hold more usage than shown."""
from __future__ import annotations

from datetime import datetime


def floor_hour(ts: float) -> float:
    return datetime.fromtimestamp(ts).replace(minute=0, second=0, microsecond=0).timestamp()


def current_window(timestamps, now: float, length: float) -> tuple[float, float] | None:
    """(start, end) of the window `now` falls in, or None when no window is open (the next message
    starts one)."""
    start = None
    for ts in sorted(t for t in timestamps if t and t <= now):
        if start is None or ts >= start + length:
            start = floor_hour(ts)
    if start is None or now >= start + length:
        return None
    return start, start + length
