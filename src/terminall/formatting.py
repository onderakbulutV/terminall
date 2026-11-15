"""Small, pure helpers that turn numbers, paths and timestamps into short display text."""
from __future__ import annotations

import time
from datetime import datetime

from .config import HOME


def parse_ts(s) -> float:
    if not s:
        return 0.0
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0.0

def ago(ts: float, now: float | None = None) -> str:
    if not ts:
        return "-"
    d = max(0, int((now or time.time()) - ts))
    if d < 60:
        return f"{d}s"
    if d < 3600:
        return f"{d // 60}m"
    if d < 86400:
        return f"{d // 3600}h {d % 3600 // 60}m"
    return f"{d // 86400}d"

def fmt_dur(sec: float) -> str:
    sec = max(0, int(sec))
    if sec < 60:
        return f"{sec}s"
    if sec < 3600:
        return f"{sec // 60}m {sec % 60}s" if sec < 600 else f"{sec // 60}m"
    return f"{sec // 3600}h {sec % 3600 // 60}m"

def short_path(p: str, base: str | None = None) -> str:
    if not p:
        return ""
    if base and p.startswith(base.rstrip("/") + "/"):
        return p[len(base.rstrip("/")) + 1:]
    if p.startswith(HOME):
        return "~" + p[len(HOME):]
    return p

def fmt_tok(n: int) -> str:
    if n >= 1_000_000_000:
        return f"{n / 1e9:.1f}B"
    if n >= 1_000_000:
        return f"{n / 1e6:.1f}M"
    if n >= 1_000:
        return f"{n / 1e3:.1f}K"
    return str(n)

def one_line(s: str, n: int = 90) -> str:
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"

def today_start() -> float:
    lt = time.localtime()
    return time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 0, 0, 0, 0, 0, -1))

def spark_counts(times, now: float, n: int = 12, span: float = 1800) -> list[int]:
    """Counts timestamps from the last `span` seconds into n buckets (oldest first)."""
    b = [0] * n
    start = now - span
    for ts in times:
        if ts >= start:
            b[min(n - 1, int((ts - start) / span * n))] += 1
    return b
